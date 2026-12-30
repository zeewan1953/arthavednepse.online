"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState, useRef, useCallback } from "react";
import { useAuth } from "@/lib/useAuth";
import {
  getFirebaseAuth,
  getFirebaseDb,
  getFirebaseStorage,
  isFirebaseConfigured,
} from "@/lib/firebase";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  updateProfile,
  type User as FbUser,
} from "firebase/auth";
import {
  ref,
  push,
  onValue,
  set,
  serverTimestamp,
  update,
  get,
  remove,
} from "firebase/database";
import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";

type Contact = { key: string; email: string; mobile?: string; name: string; photoURL?: string };
type ChatMsg = { id: string; from: string; name: string; photoURL?: string; text: string; ts: number };
type CallData = { id: string; caller: string; callee: string; video: boolean; status: string; offer?: any; answer?: any };

function sanitize(s: string) {
  return s.replace(/[.#$/\[\]]/g, "_");
}

const ICE_SERVERS = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }] };

export default function ConnectPage() {
  const { user: appUser } = useAuth();
  const auth = getFirebaseAuth();
  const db = getFirebaseDb();
  const storage = getFirebaseStorage();

  const [fbUser, setFbUser] = useState<FbUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState("");

  const [profileName, setProfileName] = useState("");
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);
  const [mobile, setMobile] = useState("");

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [activeContact, setActiveContact] = useState<Contact | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [text, setText] = useState("");

  const [showAdd, setShowAdd] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [addMsg, setAddMsg] = useState("");

  const [callStatus, setCallStatus] = useState("");
  const [incomingCall, setIncomingCall] = useState<CallData | null>(null);
  const [inCall, setInCall] = useState(false);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  const meEmail = (appUser?.email ?? "").toLowerCase();
  const meName = appUser?.name ?? (meEmail ? meEmail.split("@")[0] : "User");
  const meKey = meEmail ? sanitize(meEmail) : "";

  // Auto sign in to Firebase using the main app identity.
  useEffect(() => {
    if (!auth || !meEmail) return;
    const password = "arthaved-connect-" + meEmail;
    (async () => {
      try {
        try {
          await signInWithEmailAndPassword(auth, meEmail, password);
        } catch {
          const cred = await createUserWithEmailAndPassword(auth, meEmail, password);
          if (meName) await updateProfile(cred.user, { displayName: meName });
        }
      } catch (e: any) {
        setAuthError(e?.message ?? "Firebase auth failed");
      }
    })();
  }, [auth, meEmail, meName]);

  useEffect(() => {
    if (!auth) return;
    const unsub = onAuthStateChanged(auth, (u) => {
      setFbUser(u);
      setAuthReady(true);
      if (u && db) {
        set(ref(db, `users/${sanitize(u.email ?? meEmail)}`), {
          name: u.displayName ?? meName,
          photoURL: u.photoURL ?? null,
          email: u.email ?? meEmail,
          mobile: mobile || null,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        setProfileName(u.displayName ?? meName);
        setProfilePhoto(u.photoURL ?? null);
      }
    });
    return () => unsub();
  }, [auth, db, meEmail, meName, mobile]);

  // Load contacts list
  useEffect(() => {
    if (!db || !meKey) return;
    const r = ref(db, `contacts/${meKey}`);
    const unsub = onValue(r, (snap) => {
      const val = snap.val() || {};
      const list: Contact[] = Object.entries(val).map(([k, v]: any) => ({
        key: k,
        email: v.email ?? k.replace(/_/g, "."),
        mobile: v.mobile,
        name: v.name ?? (v.email ?? k).split("@")[0],
        photoURL: v.photoURL ?? null,
      }));
      setContacts(list);
    });
    return () => unsub();
  }, [db, meKey]);

  // Load messages for active conversation
  useEffect(() => {
    if (!db || !meKey || !activeContact) return;
    const convId = [meKey, activeContact.key].sort().join("_");
    const r = ref(db, `chats/${convId}/messages`);
    const unsub = onValue(r, (snap) => {
      const val = snap.val() || {};
      const list: ChatMsg[] = Object.entries(val).map(([id, v]: any) => ({
        id,
        from: v.from,
        name: v.name,
        photoURL: v.photoURL,
        text: v.text,
        ts: v.ts ?? 0,
      }));
      list.sort((a, b) => a.ts - b.ts);
      setMessages(list);
    });
    return () => unsub();
  }, [db, meKey, activeContact]);

  // Incoming call listener
  useEffect(() => {
    if (!db || !meKey) return;
    const r = ref(db, "calls");
    const unsub = onValue(r, (snap) => {
      const val = snap.val() || {};
      for (const [id, c] of Object.entries(val)) {
        const call = c as any;
        if (call.callee === meKey && call.status === "ringing" && !incomingCall) {
          setIncomingCall({ id, caller: call.caller, callee: call.callee, video: !!call.video, status: call.status, offer: call.offer });
          break;
        }
      }
    });
    return () => unsub();
  }, [db, meKey, incomingCall]);

  async function saveProfile() {
    if (!fbUser || !db) return;
    try {
      if (auth) await updateProfile(fbUser, { displayName: profileName || null });
      await set(ref(db, `users/${meKey}`), {
        name: profileName || meName,
        photoURL: profilePhoto,
        email: meEmail,
        mobile: mobile || null,
        updatedAt: serverTimestamp(),
      });
    } catch (e: any) {
      setAuthError(e?.message ?? "Profile save failed");
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !fbUser || !storage || !db) return;
    try {
      const sref = storageRef(storage, `profiles/${meKey}/${file.name}`);
      await uploadBytes(sref, file);
      const url = await getDownloadURL(sref);
      if (auth) await updateProfile(fbUser, { photoURL: url });
      setProfilePhoto(url);
      await update(ref(db, `users/${meKey}`), { photoURL: url });
    } catch (err: any) {
      setAuthError(err?.message ?? "Photo upload failed");
    }
  }

  async function addContact() {
    if (!db || !meKey || !addQuery.trim()) return;
    setAddMsg("");
    const q = addQuery.trim().toLowerCase();
    let found: any = null;
    let foundKey = "";
    if (q.includes("@")) {
      foundKey = sanitize(q);
      const snap = await get(ref(db, `users/${foundKey}`));
      if (snap.exists()) found = snap.val();
    } else {
      const snap = await get(ref(db, "users"));
      const val = snap.val() || {};
      for (const [k, v] of Object.entries(val)) {
        if ((v as any)?.mobile === q || (v as any)?.mobile?.replace(/\D/g, "") === q.replace(/\D/g, "")) {
          found = v;
          foundKey = k;
          break;
        }
      }
    }
    if (!found) {
      setAddMsg("User not found. They must sign in to the app first.");
      return;
    }
    if (foundKey === meKey) {
      setAddMsg("That is your own account.");
      return;
    }
    await set(ref(db, `contacts/${meKey}/${foundKey}`), {
      email: found.email ?? q,
      mobile: found.mobile ?? null,
      name: found.name ?? (found.email ?? q).split("@")[0],
      photoURL: found.photoURL ?? null,
      addedAt: serverTimestamp(),
    });
    setAddMsg("Contact added.");
    setAddQuery("");
    setTimeout(() => setShowAdd(false), 800);
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!db || !meKey || !activeContact || !text.trim()) return;
    const convId = [meKey, activeContact.key].sort().join("_");
    await push(ref(db, `chats/${convId}/messages`), {
      from: meKey,
      name: profileName || meName,
      photoURL: profilePhoto,
      text: text.trim(),
      ts: Date.now(),
    });
    setText("");
  }

  function cleanupCall() {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    setInCall(false);
    setIncomingCall(null);
    setCallStatus("");
  }

  async function startCall(video: boolean) {
    if (!db || !meKey || !activeContact) return;
    setCallStatus("Calling...");
    try {
      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcRef.current = pc;
      const stream = await navigator.mediaDevices.getUserMedia({ video, audio: true });
      localStreamRef.current = stream;
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      pc.ontrack = (ev) => {
        if (remoteVideoRef.current) remoteVideoRef.current.srcObject = ev.streams[0];
      };

      const callRef = push(ref(db, "calls"));
      const callId = callRef.key!;

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          push(ref(db, `calls/${callId}/callerCandidates`), ev.candidate.toJSON());
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await set(callRef, {
        offer: { type: offer.type, sdp: offer.sdp },
        caller: meKey,
        callee: activeContact.key,
        video,
        status: "ringing",
      });

      // Listen for answer
      const answerUnsub = onValue(ref(db, `calls/${callId}/answer`), async (snap) => {
        const ans = snap.val();
        if (ans && pc.signalingState !== "stable") {
          await pc.setRemoteDescription(new RTCSessionDescription(ans));
        }
      });
      // Listen for callee ICE candidates
      const candUnsub = onValue(ref(db, `calls/${callId}/calleeCandidates`), (snap) => {
        const val = snap.val() || {};
        Object.values(val).forEach(async (c: any) => {
          try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {}
        });
      });

      setInCall(true);
      setCallStatus(`Ringing ${activeContact.name}...`);

      // Cleanup on call end
      onValue(ref(db, `calls/${callId}/status`), (snap) => {
        if (snap.val() === "ended") {
          answerUnsub();
          candUnsub();
          cleanupCall();
          remove(ref(db, `calls/${callId}`)).catch(() => {});
        }
      });
    } catch (err: any) {
      setCallStatus(err?.message ?? "Call failed");
      cleanupCall();
    }
  }

  async function acceptCall(call: CallData) {
    if (!db || !meKey) return;
    setIncomingCall(null);
    setCallStatus("Connecting...");
    try {
      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcRef.current = pc;
      const stream = await navigator.mediaDevices.getUserMedia({ video: call.video, audio: true });
      localStreamRef.current = stream;
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      pc.ontrack = (ev) => {
        if (remoteVideoRef.current) remoteVideoRef.current.srcObject = ev.streams[0];
      };

      const callId = call.id;
      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          push(ref(db, `calls/${callId}/calleeCandidates`), ev.candidate.toJSON());
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(call.offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await update(ref(db, `calls/${callId}`), {
        answer: { type: answer.type, sdp: answer.sdp },
        status: "connected",
      });

      // Listen for caller ICE candidates
      onValue(ref(db, `calls/${callId}/callerCandidates`), (snap) => {
        const val = snap.val() || {};
        Object.values(val).forEach(async (c: any) => {
          try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {}
        });
      });

      setInCall(true);
      setCallStatus("Connected");
    } catch (err: any) {
      setCallStatus(err?.message ?? "Call failed");
      cleanupCall();
    }
  }

  async function rejectCall(call: CallData) {
    if (!db) return;
    await update(ref(db, `calls/${call.id}`), { status: "ended" });
    setIncomingCall(null);
  }

  async function endCall() {
    if (incomingCall && db) {
      await update(ref(db, `calls/${incomingCall.id}`), { status: "ended" }).catch(() => {});
    }
    cleanupCall();
  }

  if (!isFirebaseConfigured()) {
    return (
      <div className="p-6">
        <h1 className="text-xl font-bold">अर्थावेद Connect</h1>
        <p className="mt-2 text-sm text-red-600">Firebase is not configured. Set NEXT_PUBLIC_FIREBASE_* env vars.</p>
      </div>
    );
  }

  if (!appUser) {
    return (
      <div className="p-6">
        <h1 className="text-xl font-bold">अर्थावेद Connect</h1>
        <p className="mt-2 text-sm text-gray-600">Please sign in to the main app first to use Connect.</p>
      </div>
    );
  }

  if (!authReady || !fbUser) {
    return <div className="p-6">Loading...</div>;
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col bg-white">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex items-center gap-3">
          {profilePhoto ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profilePhoto} alt="me" className="h-10 w-10 rounded-full object-cover border-2 border-primary" />
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15 text-sm font-bold text-primary border-2 border-primary">
              {(profileName || meName)[0].toUpperCase()}
            </div>
          )}
          <div className="leading-tight">
            <div className="text-sm font-bold text-gray-900">{profileName || meName}</div>
            <div className="text-xs text-gray-500">{meEmail}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowAdd(true)}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-white hover:opacity-90 shadow"
            title="Add contact"
          >
            +
          </button>
        </div>
      </div>

      {/* Incoming call banner */}
      {incomingCall && (
        <div className="flex items-center justify-between bg-green-50 border-b border-green-200 px-4 py-3">
          <div className="text-sm font-semibold text-green-800">
            Incoming {incomingCall.video ? "video" : "audio"} call from {incomingCall.caller}
          </div>
          <div className="flex gap-2">
            <button onClick={() => acceptCall(incomingCall)} className="rounded-full bg-green-600 px-4 py-1.5 text-sm font-bold text-white">Accept</button>
            <button onClick={() => rejectCall(incomingCall)} className="rounded-full bg-red-600 px-4 py-1.5 text-sm font-bold text-white">Reject</button>
          </div>
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">
        {/* Contacts */}
        <div className="w-1/3 min-w-[220px] border-r border-gray-200 bg-gray-50 overflow-y-auto">
          {contacts.length === 0 && (
            <div className="p-4 text-sm text-gray-500">No contacts yet. Tap + to add.</div>
          )}
          {contacts.map((c) => (
            <button
              key={c.key}
              onClick={() => setActiveContact(c)}
              className={`flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white ${
                activeContact?.key === c.key ? "bg-white border-l-4 border-primary" : ""
              }`}
            >
              {c.photoURL ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.photoURL} alt="" className="h-10 w-10 rounded-full object-cover" />
              ) : (
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15 text-sm font-bold text-primary">
                  {(c.name || "U")[0].toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-gray-900">{c.name}</div>
                <div className="truncate text-xs text-gray-500">{c.email}</div>
              </div>
            </button>
          ))}
        </div>

        {/* Chat */}
        <div className="flex flex-1 flex-col bg-white">
          {activeContact ? (
            <>
              <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3 bg-white">
                <div className="flex items-center gap-3">
                  {activeContact.photoURL ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={activeContact.photoURL} alt="" className="h-9 w-9 rounded-full object-cover" />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/15 text-sm font-bold text-primary">
                      {(activeContact.name || "U")[0].toUpperCase()}
                    </div>
                  )}
                  <div className="text-sm font-bold text-gray-900">{activeContact.name}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => startCall(false)}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary hover:bg-primary/20"
                    title="Audio call"
                  >
                    📞
                  </button>
                  <button
                    onClick={() => startCall(true)}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary hover:bg-primary/20"
                    title="Video call"
                  >
                    🎥
                  </button>
                </div>
              </div>

              {callStatus && <div className="px-4 py-1 text-xs text-gray-500 bg-gray-50">{callStatus}</div>}

              {inCall && (
                <div className="flex gap-2 px-4 py-2 bg-gray-50 border-b border-gray-200">
                  <video ref={localVideoRef} autoPlay muted playsInline className="h-24 w-32 rounded-lg bg-black object-cover" />
                  <video ref={remoteVideoRef} autoPlay playsInline className="h-24 w-32 rounded-lg bg-black object-cover" />
                  <button onClick={endCall} className="self-center rounded-full bg-red-600 px-4 py-2 text-sm font-bold text-white">End</button>
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-white">
                {messages.map((m) => {
                  const mine = m.from === meKey;
                  return (
                    <div key={m.id} className={`flex items-end gap-2 ${mine ? "flex-row-reverse" : ""}`}>
                      {m.photoURL ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={m.photoURL} alt="" className="h-7 w-7 rounded-full object-cover" />
                      ) : (
                        <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gray-200 text-xs font-bold text-gray-600">
                          {(m.name || "U")[0].toUpperCase()}
                        </div>
                      )}
                      <div
                        className={`max-w-[70%] rounded-2xl px-3 py-2 text-sm shadow-sm ${
                          mine ? "bg-primary text-white" : "bg-gray-100 text-gray-900"
                        }`}
                      >
                        {!mine && <div className="mb-0.5 text-[10px] font-semibold opacity-70">{m.name}</div>}
                        {m.text}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-gray-200 p-3 bg-white">
                <form onSubmit={sendMessage} className="flex gap-2">
                  <input
                    type="text"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="Type a message..."
                    className="flex-1 rounded-full border border-gray-300 bg-gray-50 px-4 py-2 text-sm focus:border-primary focus:outline-none"
                  />
                  <button type="submit" className="rounded-full bg-primary px-5 py-2 text-sm font-bold text-white shadow hover:opacity-90">
                    Send
                  </button>
                </form>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-gray-500">
              Select a contact to start chatting.
            </div>
          )}
        </div>
      </div>

      {/* Profile edit (bottom) */}
      <div className="border-t border-gray-200 bg-gray-50 px-4 py-2">
        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="text"
            value={profileName}
            onChange={(e) => setProfileName(e.target.value)}
            placeholder="Display name"
            className="flex-1 min-w-[120px] rounded border border-gray-300 px-2 py-1 text-sm"
          />
          <input
            type="tel"
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            placeholder="Mobile number"
            className="flex-1 min-w-[120px] rounded border border-gray-300 px-2 py-1 text-sm"
          />
          <label className="cursor-pointer rounded bg-blue-600 px-3 py-1 text-sm text-white">
            Photo
            <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} />
          </label>
          <button onClick={saveProfile} className="rounded bg-green-600 px-3 py-1 text-sm text-white">
            Save
          </button>
        </div>
        {authError && <div className="mt-1 text-xs text-red-600">{authError}</div>}
      </div>

      {/* Add contact modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-bold text-gray-900">Add contact</h2>
            <p className="mt-1 text-xs text-gray-500">Enter email or mobile number of a registered user.</p>
            <input
              type="text"
              value={addQuery}
              onChange={(e) => setAddQuery(e.target.value)}
              placeholder="email@example.com or 98XXXXXXXX"
              className="mt-3 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
            {addMsg && <div className="mt-2 text-xs text-gray-600">{addMsg}</div>}
            <div className="mt-4 flex gap-2">
              <button
                onClick={addContact}
                className="flex-1 rounded-lg bg-primary py-2 text-sm font-bold text-white shadow"
              >
                Add
              </button>
              <button
                onClick={() => setShowAdd(false)}
                className="flex-1 rounded-lg bg-gray-200 py-2 text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
