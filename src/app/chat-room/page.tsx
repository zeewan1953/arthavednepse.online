"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState, useRef, useCallback } from "react";
import { Room, RoomEvent, Track, createLocalVideoTrack } from "livekit-client";

type Me = { id: string; name: string; email: string | null; profilePicture: string | null; anId: string; bio?: string | null };
type UserRow = { id: string; name: string; email: string | null; profilePicture: string | null; anId: string | null; status: string; followersCount?: number; followingCount?: number; isFollowing?: boolean; followsMe?: boolean; mutual?: boolean; bio?: string | null };
type Conv = { id: string; type: string; name: string | null; isPublic?: boolean; members: { userId: string; role: string }[]; lastMessage: { text: string; senderId: string; createdAt: number } | null };
type Msg = { id: number; conversationId: string; senderId: string; text: string; replyToId: number | null; createdAt: number; deletedAt: number | null };

const ICE = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }] };

export default function ChatRoomPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [tab, setTab] = useState<"chats" | "users" | "groups">("groups");

  const [conversations, setConversations] = useState<Conv[]>([]);
  const [activeConv, setActiveConv] = useState<Conv | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [users, setUsers] = useState<UserRow[]>([]);
  const [search, setSearch] = useState("");
  const [anSuffix, setAnSuffix] = useState("");
  const [anStatus, setAnStatus] = useState<"idle" | "loading" | "found" | "notfound" | "error" | "invalid">("idle");
  const [foundUser, setFoundUser] = useState<UserRow | null>(null);
  const [friends, setFriends] = useState<string[]>([]);
  const [incomingReqs, setIncomingReqs] = useState<any[]>([]);
  const [outgoingReqs, setOutgoingReqs] = useState<any[]>([]);
  const [blocked, setBlocked] = useState<string[]>([]);

  const [showAdd, setShowAdd] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [addMsg, setAddMsg] = useState("");
  const [showGroup, setShowGroup] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupMembers, setGroupMembers] = useState<string[]>([]);

  const [incomingCall, setIncomingCall] = useState<any>(null);
  const [incomingCallerName, setIncomingCallerName] = useState<string>("");
  const [inCall, setInCall] = useState(false);
  const [callStatus, setCallStatus] = useState("");
  const [callVideo, setCallVideo] = useState(false);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const currentCallIdRef = useRef<string | null>(null);
  const callTimeoutRef = useRef<any>(null);
  const processedCandsRef = useRef<Set<string>>(new Set());
  const lkRoomRef = useRef<Room | null>(null);
  const remoteTrackRef = useRef<any>(null);

  // auth
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mr = await fetch("/api/chat-room/me", { cache: "no-store", credentials: "include" });
        const mj = mr.ok ? await mr.json() : null;
        if (!cancelled && mj?.ok) setMe(mj.user);
        else if (!cancelled) window.location.replace("/login?next=/chat-room");
      } catch {
        if (!cancelled) window.location.replace("/login?next=/chat-room");
      } finally {
        if (!cancelled) setAuthReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const loadConversations = useCallback(async () => {
    const r = await fetch("/api/chat-room/conversations", { cache: "no-store", credentials: "include" });
    if (r.ok) { const d = await r.json(); setConversations(d.conversations ?? []); }
  }, []);

  const loadFriends = useCallback(async () => {
    const r = await fetch("/api/chat-room/friends", { cache: "no-store", credentials: "include" });
    if (r.ok) {
      const d = await r.json();
      setFriends(d.friends ?? []);
      setIncomingReqs(d.incoming ?? []);
      setOutgoingReqs(d.outgoing ?? []);
      setBlocked(d.blocked ?? []);
    }
  }, []);

  const loadUsers = useCallback(async (q: string) => {
    const r = await fetch(`/api/chat-room/users?q=${encodeURIComponent(q)}`, { cache: "no-store", credentials: "include" });
    if (r.ok) { const d = await r.json(); setUsers(d.users ?? []); }
  }, []);

  const anSearchReq = useRef(0);
  const searchAnId = useCallback(async (suffix: string) => {
    const full = ("AN" + suffix).toUpperCase();
    if (suffix.length < 8) { setAnStatus(suffix.length === 0 ? "idle" : "invalid"); setFoundUser(null); return; }
    if (!/^[A-Z0-9]{8}$/.test(suffix.toUpperCase())) { setAnStatus("invalid"); setFoundUser(null); return; }
    const reqId = ++anSearchReq.current;
    setAnStatus("loading");
    setFoundUser(null);
    try {
      const r = await fetch(`/api/chat-room/users?q=${encodeURIComponent(full)}`, { cache: "no-store", credentials: "include" });
      if (reqId !== anSearchReq.current) return;
      if (!r.ok) { setAnStatus("error"); return; }
      const d = await r.json();
      const list = (d.users ?? []) as UserRow[];
      const match = list.find((u) => (u.anId ?? "").toUpperCase() === full) ?? list[0] ?? null;
      if (match) { setFoundUser(match); setAnStatus("found"); }
      else { setFoundUser(null); setAnStatus("notfound"); }
    } catch {
      if (reqId === anSearchReq.current) setAnStatus("error");
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { searchAnId(anSuffix); }, 250);
    return () => clearTimeout(t);
  }, [anSuffix, searchAnId]);

  useEffect(() => { if (me) { loadConversations(); loadFriends(); loadUsers(""); } }, [me, loadConversations, loadFriends, loadUsers]);

  useEffect(() => {
    if (!me) return;
    const t = setInterval(loadConversations, 4000);
    return () => clearInterval(t);
  }, [me, loadConversations]);

  useEffect(() => {
    if (!activeConv) return;
    let last = 0;
    const fetchMsgs = async () => {
      const r = await fetch(`/api/chat-room/messages?conversationId=${encodeURIComponent(activeConv.id)}${last ? `&since=${last}` : ""}`, { cache: "no-store", credentials: "include" });
      if (r.ok) {
        const d = await r.json();
        const newMsgs: Msg[] = d.messages ?? [];
        if (newMsgs.length) {
          setMessages((prev) => {
            const ids = new Set(prev.map((m) => m.id));
            const merged = [...prev];
            for (const m of newMsgs) if (!ids.has(m.id)) merged.push(m);
            merged.sort((a, b) => a.createdAt - b.createdAt);
            return merged;
          });
          last = Math.max(last, ...newMsgs.map((m) => m.createdAt));
        }
      }
    };
    fetchMsgs();
    const t = setInterval(fetchMsgs, 2000);
    return () => clearInterval(t);
  }, [activeConv]);

  const ackedCallRef = useRef<string | null>(null);
  const ringtoneRef = useRef<any>(null);
  function startRingtone() {
    try {
      const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      if (ringtoneRef.current) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 440;
      gain.gain.value = 0.05;
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start();
      const iv = setInterval(() => { try { gain.gain.value = gain.gain.value > 0 ? 0 : 0.05; } catch {} }, 500);
      ringtoneRef.current = { ctx, osc, iv };
    } catch {}
  }
  function stopRingtone() {
    const r = ringtoneRef.current;
    if (r) {
      try { clearInterval(r.iv); } catch {}
      try { r.osc.stop(); } catch {}
      try { r.ctx.close(); } catch {}
      ringtoneRef.current = null;
    }
  }

  useEffect(() => {
    if (!me) return;
    const t = setInterval(async () => {
      const r = await fetch("/api/chat-room/calls", { cache: "no-store", credentials: "include" });
      if (r.ok) {
        const d = await r.json();
        const inc = (d.incoming ?? [])[0];
        if (inc && !inCall && !incomingCall) {
          setIncomingCall(inc);
          const caller = users.find((u) => u.id === inc.callerId);
          setIncomingCallerName(caller?.name || "Someone");
          startRingtone();
          if (ackedCallRef.current !== inc.id) {
            ackedCallRef.current = inc.id;
            setTimeout(() => {
              fetch(`/api/chat-room/calls/${inc.id}`, {
                method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ status: "ringing" }),
              }).catch(() => {});
            }, 150);
          }
        }
      }
    }, 1000);
    return () => clearInterval(t);
  }, [me, inCall, incomingCall, users]);

  async function openConv(conv: Conv) {
    setActiveConv(conv);
    setMessages([]);
    const r = await fetch(`/api/chat-room/messages?conversationId=${encodeURIComponent(conv.id)}`, { cache: "no-store", credentials: "include" });
    if (r.ok) { const d = await r.json(); setMessages(d.messages ?? []); }
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConv || !text.trim()) return;
    await fetch("/api/chat-room/messages", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId: activeConv.id, text }),
    });
    setText("");
  }

  function findConvWithUser(userId: string): Conv | undefined {
    return conversations.find((c) => c.type === "direct" && c.members.some((m) => m.userId === userId));
  }

  async function startDirectChat(userId: string): Promise<Conv | null> {
    const existing = findConvWithUser(userId);
    if (existing) { openConv(existing); setTab("chats"); return existing; }
    const r = await fetch("/api/chat-room/conversations", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "direct", userId }),
    });
    if (r.ok) {
      const d = await r.json();
      const listR = await fetch("/api/chat-room/conversations", { cache: "no-store", credentials: "include" });
      let conv: Conv = { id: d.id, type: "direct", name: null, members: [], lastMessage: null };
      if (listR.ok) {
        const ld = await listR.json();
        const found = (ld.conversations ?? []).find((c: Conv) => c.id === d.id);
        if (found) conv = found;
        setConversations(ld.conversations ?? []);
      }
      openConv(conv);
      setTab("chats");
      return conv;
    }
    return null;
  }

  async function createGroup() {
    if (!groupName.trim()) return;
    await fetch("/api/chat-room/conversations", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "group", name: groupName, members: groupMembers }),
    });
    setGroupName(""); setGroupMembers([]); setShowGroup(false);
    await loadConversations();
  }

  async function friendAction(action: string, targetUserId: string) {
    await fetch("/api/chat-room/friends", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, targetUserId }),
    });
    await loadFriends();
    await loadUsers(search);
  }

  async function addContact() {
    setAddMsg("");
    const q = addQuery.trim().toLowerCase();
    const found = users.find((u) => (u.email ?? "").toLowerCase() === q || (u.anId ?? "").toLowerCase() === q || (u.id === q));
    let target = found;
    if (!target) {
      await loadUsers(q);
      target = users.find((u) => (u.email ?? "").toLowerCase() === q || (u.anId ?? "").toLowerCase() === q);
    }
    if (!target) { setAddMsg("User not found. They must sign in to the app first."); return; }
    if (target.id === me?.id) { setAddMsg("That is your own account."); return; }
    await friendAction("request", target.id);
    setAddMsg("Friend request sent.");
    setAddQuery("");
    setTimeout(() => setShowAdd(false), 800);
  }

  async function reactMsg(messageId: number, emoji: string) {
    await fetch("/api/chat-room/reactions", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId, emoji }),
    });
  }

  async function deleteMsg(messageId: number) {
    await fetch("/api/chat-room/messages", {
      method: "DELETE", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId }),
    });
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, deletedAt: Date.now(), text: "" } : m)));
  }

  function cleanupCall() {
    stopRingtone();
    if (callTimeoutRef.current) { clearTimeout(callTimeoutRef.current); callTimeoutRef.current = null; }
    if (lkRoomRef.current) { try { lkRoomRef.current.disconnect(); } catch {} lkRoomRef.current = null; }
    if (localStreamRef.current) { localStreamRef.current.getTracks().forEach((t) => t.stop()); localStreamRef.current = null; }
    if (pcRef.current) { pcRef.current.close(); pcRef.current = null; }
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    setInCall(false); setIncomingCall(null); setIncomingCallerName(""); setCallStatus(""); currentCallIdRef.current = null; processedCandsRef.current = new Set();
  }

  async function joinLiveKitRoom(roomName: string, otherUserId: string, video: boolean) {
    // Request camera/mic permission directly up front.
    try {
      const stream = await navigator.mediaDevices.getUserMedia(video ? { video: true, audio: true } : { audio: true });
      localStreamRef.current = stream;
      if (video && localVideoRef.current) localVideoRef.current.srcObject = stream;
    } catch (e) {
      setCallStatus(video ? "Camera/mic permission denied" : "Mic permission denied");
      throw new Error("permission denied");
    }
    const r = await fetch("/api/chat-room/livekit/token", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room: roomName, otherUserId, video }),
    });
    const d = await r.json();
    if (!d?.ok) throw new Error(d?.error ?? "token failed");
    const room = new Room();
    lkRoomRef.current = room;
    room.on(RoomEvent.TrackSubscribed, (track: any) => {
      if (track.kind === Track.Kind.Video || track.kind === "video") {
        if (remoteVideoRef.current) track.attach(remoteVideoRef.current);
      } else if (track.kind === Track.Kind.Audio || track.kind === "audio") {
        const el = document.createElement("audio");
        el.autoplay = true;
        track.attach(el);
        document.body.appendChild(el);
      }
    });
    room.on(RoomEvent.Disconnected, () => { cleanupCall(); });
    await room.connect(d.url, d.token);
    await room.localParticipant.setMicrophoneEnabled(true);
    if (video) {
      try {
        const vtrack = await createLocalVideoTrack();
        await room.localParticipant.publishTrack(vtrack);
        if (localVideoRef.current) vtrack.attach(localVideoRef.current);
      } catch (e) {
        setCallStatus("Camera unavailable");
      }
    }
  }

  async function startCall(video: boolean, convArg?: Conv | null, otherArg?: string) {
    const conv = convArg ?? activeConv;
    if (!conv) return;
    const other = otherArg ?? conv.members.map((m) => m.userId).find((id) => id !== me?.id);
    if (!other) return;
    const roomName = `call-${conv.id}`;
    setCallVideo(video); setCallStatus("Calling..."); setInCall(true);
    let timeoutHandle: any = null;
    try {
      const r = await fetch("/api/chat-room/calls", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ calleeId: other, conversationId: conv.id, video }),
      });
      const d = await r.json();
      if (!d?.ok) throw new Error(d?.error ?? "call failed");
      if (d.error === "busy") throw new Error("User is busy");
      currentCallIdRef.current = d.id;
      await joinLiveKitRoom(roomName, other, video);
      if (!d.online) setCallStatus("Calling...");
      const poll = setInterval(async () => {
        const cid = currentCallIdRef.current;
        if (!cid) { clearInterval(poll); return; }
        const rr = await fetch(`/api/chat-room/calls/${cid}`, { cache: "no-store", credentials: "include" });
        if (!rr.ok) return;
        const dd = await rr.json();
        const st = dd.call?.status;
        if (st === "calling") setCallStatus("Calling...");
        else if (st === "ringing") setCallStatus("Ringing...");
        else if (st === "connected" || st === "accepted") setCallStatus("Connected");
        else if (st === "rejected") { clearInterval(poll); setCallStatus("Call declined"); setTimeout(cleanupCall, 1500); }
        else if (st === "busy") { clearInterval(poll); setCallStatus("User is busy"); setTimeout(cleanupCall, 1500); }
        else if (st === "ended" || st === "missed" || st === "failed" || st === "cancelled") { clearInterval(poll); setCallStatus(st === "missed" ? "No answer" : "Call ended"); setTimeout(cleanupCall, 1500); }
      }, 1500);
      callTimeoutRef.current = setTimeout(async () => {
        const cid = currentCallIdRef.current;
        if (!cid) return;
        try {
          const rr = await fetch(`/api/chat-room/calls/${cid}`, { cache: "no-store", credentials: "include" });
          if (rr.ok) {
            const dd = await rr.json();
            const st = dd.call?.status;
            if (st === "calling" || st === "ringing") {
              await fetch(`/api/chat-room/calls/${cid}`, { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "missed", reason: "no-answer" }) });
              setCallStatus(d.online ? "No answer" : "User is offline");
              setTimeout(cleanupCall, 1500);
            }
          }
        } catch {}
      }, 25000);
    } catch (err: any) {
      setCallStatus(err?.message ?? "Call failed");
      cleanupCall();
    }
  }

  async function acceptCall(call: any) {
    stopRingtone();
    setIncomingCall(null);
    const video = call.type === "video";
    setCallVideo(video);
    setCallStatus("Connecting...");
    setInCall(true);
    try {
      const roomName = call.conversationId ? `call-${call.conversationId}` : `call-${[call.callerId, call.calleeId].sort().join("_")}`;
      currentCallIdRef.current = call.id;
      await joinLiveKitRoom(roomName, call.callerId, video);
      await fetch(`/api/chat-room/calls/${call.id}`, {
        method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "connected" }),
      });
      setCallStatus("Connected");
      const poll = setInterval(async () => {
        const cid = currentCallIdRef.current;
        if (!cid) { clearInterval(poll); return; }
        const rr = await fetch(`/api/chat-room/calls/${cid}`, { cache: "no-store", credentials: "include" });
        if (!rr.ok) return;
        const dd = await rr.json();
        const st = dd.call?.status;
        if (st === "ended" || st === "rejected") { clearInterval(poll); cleanupCall(); }
      }, 2000);
    } catch (err: any) {
      setCallStatus(err?.message ?? "Call failed");
      cleanupCall();
    }
  }

  async function rejectCall(call: any) {
    stopRingtone();
    await fetch(`/api/chat-room/calls/${call.id}`, {
      method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "rejected" }),
    });
    setIncomingCall(null);
  }

  async function endCall() {
    const cid = currentCallIdRef.current ?? incomingCall?.id;
    if (cid) {
      await fetch(`/api/chat-room/calls/${cid}`, {
        method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "ended" }),
      }).catch(() => {});
    }
    cleanupCall();
  }

  if (!authReady || !me) return null;

  const userMap = new Map(users.map((u) => [u.id, u]));
  const otherIdOf = (conv: Conv) => conv.members.map((m) => m.userId).find((id) => id !== me.id);
  const convTitle = (conv: Conv) => {
    if (conv.type === "group") return conv.name || "Group";
    const oid = otherIdOf(conv);
    const u = oid ? userMap.get(oid) : undefined;
    return u?.name || "Direct chat";
  };
  const convAvatar = (conv: Conv) => {
    if (conv.type === "group") return null;
    const oid = otherIdOf(conv);
    const u = oid ? userMap.get(oid) : undefined;
    return u?.profilePicture ?? null;
  };
  const activeOther = activeConv ? otherIdOf(activeConv) : undefined;
  const activeOtherUser = activeOther ? userMap.get(activeOther) : undefined;
  const activeOtherName = activeOtherUser?.name || (activeConv ? convTitle(activeConv) : "");

  return (
    <div className="flex h-[calc(100dvh-4rem)] flex-col bg-white text-gray-900 min-h-0">
      {/* Incoming call modal pop-up (in front) */}
      {incomingCall && !inCall && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-2 text-center text-lg font-bold">Incoming {incomingCall.type} call</div>
            <div className="mb-4 text-center text-sm text-gray-500">{incomingCallerName} is calling you</div>
            <div className="flex gap-3">
              <button onClick={() => acceptCall(incomingCall)} className="flex-1 rounded-full bg-green-600 py-2.5 text-sm font-bold text-white shadow">Accept</button>
              <button onClick={() => rejectCall(incomingCall)} className="flex-1 rounded-full bg-red-600 py-2.5 text-sm font-bold text-white shadow">Reject</button>
            </div>
          </div>
        </div>
      )}

      {/* In-call modal pop-up */}
      {inCall && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-4 shadow-2xl">
            <div className="mb-2 text-center text-sm font-bold">{callStatus || "In call"}</div>
            <div className="flex gap-2 justify-center">
              <video ref={localVideoRef} autoPlay muted playsInline className="h-32 w-40 rounded-lg bg-black object-cover" />
              <video ref={remoteVideoRef} autoPlay playsInline className="h-32 w-40 rounded-lg bg-black object-cover" />
            </div>
            <div className="mt-3 flex justify-center gap-2">
              <button onClick={async () => {
                const room = lkRoomRef.current;
                if (!room) return;
                const enabled = !room.localParticipant.isMicrophoneEnabled;
                await room.localParticipant.setMicrophoneEnabled(enabled);
              }} className="rounded-full bg-blue-50 px-4 py-2 text-xs font-bold text-blue-700">Mic</button>
              <button onClick={endCall} className="rounded-full bg-red-600 px-6 py-2 text-sm font-bold text-white">End</button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex items-center gap-3">
          {me.profilePicture ? (
            <img src={me.profilePicture} alt="me" className="h-10 w-10 rounded-full object-cover border-2 border-blue-600" />
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700 border-2 border-blue-600">
              {me.name[0].toUpperCase()}
            </div>
          )}
          <div className="leading-tight">
            <div className="text-sm font-bold">{me.name}</div>
            <div className="text-xs text-gray-500">{me.anId}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setShowAdd(true)} className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-white hover:opacity-90 shadow" title="Add friend">+</button>
          <button onClick={() => setShowGroup(true)} className="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100 text-gray-700 hover:bg-gray-200" title="Create group">G</button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-200 bg-white">
        {([["groups", "Rooms"], ["chats", "Chats"], ["users", "Users"]] as const).map(([t, label]) => (
          <button key={t} onClick={() => setTab(t as any)} className={`flex-1 py-2 text-sm font-semibold ${tab === t ? "text-blue-600 border-b-2 border-blue-600" : "text-gray-500"}`}>
            {label}
          </button>
        ))}
      </div>

      <div className="flex flex-1 overflow-hidden min-h-0">
        {/* Left list */}
        <div className={`${activeConv ? "hidden md:flex" : "flex"} w-full md:w-1/3 md:min-w-[220px] flex-col border-r border-gray-200 bg-gray-50 overflow-y-auto min-h-0`}>
          {tab === "chats" && (
            <>
              <div className="p-3">
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search chats" className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
              </div>
              {conversations.filter((c) => !search.trim() || (convTitle(c) || "").toLowerCase().includes(search.trim().toLowerCase())).length === 0 && <div className="p-4 text-sm text-gray-500">No conversations yet.</div>}
              {conversations.filter((c) => !search.trim() || (convTitle(c) || "").toLowerCase().includes(search.trim().toLowerCase())).map((c) => (
                <button key={c.id} onClick={() => openConv(c)} className={`flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white ${activeConv?.id === c.id ? "bg-white border-l-4 border-blue-600" : ""}`}>
                  {convAvatar(c) ? (
                    <img src={convAvatar(c)!} alt="" className="h-10 w-10 rounded-full object-cover" />
                  ) : (
                    <div className={`flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold ${c.type === "group" ? "bg-purple-100 text-purple-700" : "bg-blue-100 text-blue-700"}`}>
                      {(convTitle(c) || "C")[0].toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{convTitle(c)}</div>
                    <div className="truncate text-xs text-gray-500">{c.lastMessage?.text ?? ""}</div>
                  </div>
                </button>
              ))}
            </>
          )}
          {tab === "users" && (
            <>
              <div className="p-3 space-y-2">
                <div className="text-xs font-bold text-gray-500">Search user by AN ID</div>
                <div className="flex items-center rounded-lg border border-gray-300 bg-white px-2">
                  <span className="select-none font-mono text-sm font-bold text-blue-600">AN</span>
                  <input
                    value={anSuffix}
                    onChange={(e) => {
                      const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
                      setAnSuffix(v);
                    }}
                    placeholder="XXXXXXXX"
                    maxLength={8}
                    className="flex-1 px-2 py-2 text-sm font-mono outline-none"
                    inputMode="text"
                    autoCapitalize="characters"
                  />
                </div>
                {anStatus === "loading" && <div className="rounded-lg bg-gray-50 p-3 text-xs text-gray-500">Searching…</div>}
                {anStatus === "invalid" && anSuffix.length > 0 && anSuffix.length < 8 && (
                  <div className="rounded-lg bg-yellow-50 p-3 text-xs text-yellow-700">Incomplete ID. Enter all 8 characters.</div>
                )}
                {anStatus === "error" && <div className="rounded-lg bg-red-50 p-3 text-xs text-red-700">Search failed. Try again.</div>}
                {anStatus === "notfound" && (
                  <div className="rounded-lg bg-gray-50 p-3 text-xs text-gray-600">User not found. They must register first.</div>
                )}
                {anStatus === "found" && foundUser && (
                  <div className="flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3">
                    {foundUser.profilePicture ? (
                      <img src={foundUser.profilePicture} alt="" className="h-10 w-10 rounded-full object-cover" />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700">{(foundUser.name || "U")[0].toUpperCase()}</div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold">{foundUser.name}</div>
                      <div className="truncate text-xs text-gray-500">{foundUser.anId}</div>
                      {foundUser.email && <div className="truncate text-xs text-gray-400">{foundUser.email}</div>}
                      <div className="text-[10px] text-gray-500">{foundUser.status === "online" ? "Online" : "Offline"} · Followers {foundUser.followersCount ?? 0} · Following {foundUser.followingCount ?? 0}{foundUser.mutual ? " · Mutual" : ""}</div>
                      {foundUser.bio && <div className="truncate text-[10px] text-gray-500">{foundUser.bio}</div>}
                    </div>
                    <div className="flex flex-col gap-1">
                      {foundUser.id !== me?.id && (
                        <>
                          <button onClick={() => startDirectChat(foundUser.id)} className="text-xs bg-blue-600 text-white px-2 py-1 rounded">Chat</button>
                          <button onClick={() => window.location.href = `/u/${foundUser.id}`} className="text-xs bg-gray-100 text-gray-700 px-2 py-1 rounded">Profile</button>
                          {friends.includes(foundUser.id) && (
                            <>
                              <button onClick={() => { const c = findConvWithUser(foundUser.id); if (c) startCall(false, c, foundUser.id); }} className="text-xs bg-green-600 text-white px-2 py-1 rounded">Voice</button>
                              <button onClick={() => { const c = findConvWithUser(foundUser.id); if (c) startCall(true, c, foundUser.id); }} className="text-xs bg-purple-600 text-white px-2 py-1 rounded">Video</button>
                            </>
                          )}
                          <button
                            onClick={async () => {
                              await fetch("/api/chat-room/follows", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: foundUser.isFollowing ? "unfollow" : "follow", targetUserId: foundUser.id }) });
                              setFoundUser((prev) => prev ? { ...prev, isFollowing: !prev.isFollowing, followersCount: (prev.followersCount ?? 0) + (prev.isFollowing ? -1 : 1) } : prev);
                            }}
                            className={`text-xs px-2 py-1 rounded ${foundUser.isFollowing ? "bg-gray-200 text-gray-700" : "bg-blue-600 text-white"}`}
                          >{foundUser.isFollowing ? "Following" : "Follow"}</button>
                        </>
                      )}
                    </div>
                  </div>
                )}
                <input value={search} onChange={(e) => { setSearch(e.target.value); loadUsers(e.target.value); }} placeholder="Search by name, email or AN ID" className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
              </div>
              {incomingReqs.length > 0 && (
                <div className="px-3 pb-2">
                  <div className="text-xs font-bold text-gray-500 mb-1">Friend requests</div>
                  {incomingReqs.map((r) => (
                    <div key={r.id} className="flex items-center justify-between bg-white rounded-lg p-2 mb-1">
                      <span className="text-xs">{r.fromUserId}</span>
                      <div className="flex gap-1">
                        <button onClick={() => friendAction("accept", r.fromUserId)} className="text-xs bg-green-600 text-white px-2 py-1 rounded">Accept</button>
                        <button onClick={() => friendAction("reject", r.fromUserId)} className="text-xs bg-gray-200 px-2 py-1 rounded">Reject</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {users.map((u) => (
                <div key={u.id} className="flex items-center gap-3 px-4 py-3 border-b border-gray-100">
                  {u.profilePicture ? (
                    <img src={u.profilePicture} alt="" className="h-9 w-9 rounded-full object-cover" />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gray-200 text-sm font-bold text-gray-600">
                      {(u.name || "U")[0].toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{u.name}</div>
                    <div className="truncate text-xs text-gray-500">{u.anId ?? ""}</div>
                    {u.email && <div className="truncate text-xs text-gray-400">{u.email}</div>}
                    <div className="text-[10px] text-gray-500">{u.status === "online" ? "Online" : "Offline"} · Followers {u.followersCount ?? 0}{u.followsMe ? " · Follows you" : ""}</div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <button onClick={() => startDirectChat(u.id)} className="text-xs bg-blue-600 text-white px-2 py-1 rounded">Chat</button>
                    {friends.includes(u.id) && (
                      <>
                        <button onClick={() => { const c = findConvWithUser(u.id); if (c) startCall(false, c, u.id); else startDirectChat(u.id).then((cc) => cc && startCall(false, cc, u.id)); }} className="text-xs bg-green-600 text-white px-2 py-1 rounded">Voice</button>
                        <button onClick={() => { const c = findConvWithUser(u.id); if (c) startCall(true, c, u.id); else startDirectChat(u.id).then((cc) => cc && startCall(true, cc, u.id)); }} className="text-xs bg-purple-600 text-white px-2 py-1 rounded">Video</button>
                      </>
                    )}
                    {!friends.includes(u.id) && !outgoingReqs.some((r) => r.toUserId === u.id) && (
                      <button onClick={() => friendAction("request", u.id)} className="text-xs bg-gray-200 px-2 py-1 rounded">Add</button>
                    )}
                    {outgoingReqs.some((r) => r.toUserId === u.id) && (
                      <button onClick={() => friendAction("cancel", u.id)} className="text-xs bg-gray-200 px-2 py-1 rounded">Cancel</button>
                    )}
                  </div>
                </div>
              ))}
            </>
          )}
          {tab === "groups" && (
            <>
              <div className="p-3">
                <button onClick={() => setShowGroup(true)} className="w-full rounded-xl bg-purple-600 py-2 text-sm font-bold text-white shadow hover:opacity-90">+ Start a room</button>
                <p className="mt-2 text-[11px] text-gray-500">Clubhouse-style rooms: open a room, chat with members, and call when ready.</p>
              </div>
              {conversations.filter((c) => c.type === "group").length === 0 && <div className="p-4 text-sm text-gray-500">No rooms yet. Start one.</div>}
              {conversations.filter((c) => c.type === "group").map((c) => (
                <button key={c.id} onClick={() => openConv(c)} className={`flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white ${activeConv?.id === c.id ? "bg-white border-l-4 border-purple-600" : ""}`}>
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-100 text-lg font-bold text-purple-700">🎙</div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{c.name}</div>
                    <div className="truncate text-xs text-gray-500">{c.members.length} members · {c.isPublic ? "Public" : "Private"}</div>
                  </div>
                  <span className="rounded-full bg-purple-50 px-2 py-1 text-[10px] font-bold text-purple-700">Enter</span>
                </button>
              ))}
            </>
          )}
        </div>

        {/* Chat area */}
        <div className={`${activeConv ? "flex" : "hidden md:flex"} flex-1 flex-col bg-white min-h-0`}>
          {activeConv ? (
            <>
              <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3 bg-white">
                <div className="flex items-center gap-2">
                  <button onClick={() => setActiveConv(null)} className="md:hidden mr-2 text-blue-600 text-sm font-bold">←</button>
                  {activeOtherUser?.profilePicture ? (
                    <img src={activeOtherUser.profilePicture} alt="" className="h-9 w-9 rounded-full object-cover" />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700">
                      {(activeOtherName || "C")[0].toUpperCase()}
                    </div>
                  )}
                  <div>
                    <div className="text-sm font-bold">{activeOtherName}</div>
                    {activeOtherUser?.anId && <div className="text-xs text-gray-500">{activeOtherUser.anId}</div>}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {activeOther && friends.includes(activeOther) && (
                    <>
                      <button onClick={() => startCall(false)} className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-50 text-blue-700 hover:bg-blue-100" title="Audio call">📞</button>
                      <button onClick={() => startCall(true)} className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-50 text-blue-700 hover:bg-blue-100" title="Video call">🎥</button>
                    </>
                  )}
                </div>
              </div>

              {callStatus && <div className="px-4 py-1 text-xs text-gray-500 bg-gray-50">{callStatus}</div>}

              <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
                {messages.map((m) => {
                  const mine = m.senderId === me.id;
                  const senderName = m.senderId === me.id ? me.name : (userMap.get(m.senderId)?.name || "User");
                  return (
                    <div key={m.id} className={`flex items-end gap-2 ${mine ? "flex-row-reverse" : ""}`}>
                      <div className={`max-w-[70%] rounded-2xl px-3 py-2 text-sm shadow-sm ${mine ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-900"}`}>
                        {!mine && <div className="text-[10px] font-bold opacity-70 mb-0.5">{senderName}</div>}
                        {m.deletedAt ? <span className="italic opacity-70">deleted</span> : m.text}
                        <div className="flex gap-2 mt-1">
                          {!m.deletedAt && (
                            <>
                              <button onClick={() => reactMsg(m.id, "👍")} className="text-[10px] opacity-70 hover:opacity-100">👍</button>
                              {mine && <button onClick={() => deleteMsg(m.id)} className="text-[10px] opacity-70 hover:opacity-100">del</button>}
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="shrink-0 border-t border-gray-200 p-3 bg-white">
                <form onSubmit={sendMessage} className="flex gap-2">
                  <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message..." className="flex-1 rounded-full border border-gray-300 bg-gray-50 px-4 py-2 text-sm focus:border-blue-600 focus:outline-none" />
                  <button type="submit" className="rounded-full bg-blue-600 px-5 py-2 text-sm font-bold text-white shadow hover:opacity-90">Send</button>
                </form>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-gray-500">Select a conversation to start chatting.</div>
          )}
        </div>
      </div>

      {/* Add friend modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-bold">Add user</h2>
            <p className="mt-1 text-xs text-gray-500">Enter email or AN ID of a registered user.</p>
            <input value={addQuery} onChange={(e) => setAddQuery(e.target.value)} placeholder="email@example.com or AN-XXXXXXXX" className="mt-3 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
            {addMsg && <div className="mt-2 text-xs text-gray-600">{addMsg}</div>}
            <div className="mt-4 flex gap-2">
              <button onClick={addContact} className="flex-1 rounded-lg bg-blue-600 py-2 text-sm font-bold text-white shadow">Add</button>
              <button onClick={() => setShowAdd(false)} className="flex-1 rounded-lg bg-gray-200 py-2 text-sm">Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Create group modal */}
      {showGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-bold">Create group</h2>
            <input value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Group name" className="mt-3 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
            <div className="mt-3 max-h-40 overflow-y-auto">
              {users.filter((u) => friends.includes(u.id)).map((u) => (
                <label key={u.id} className="flex items-center gap-2 py-1 text-sm">
                  <input type="checkbox" checked={groupMembers.includes(u.id)} onChange={(e) => {
                    if (e.target.checked) setGroupMembers((prev) => [...prev, u.id]);
                    else setGroupMembers((prev) => prev.filter((x) => x !== u.id));
                  }} />
                  {u.name}
                </label>
              ))}
            </div>
            <div className="mt-4 flex gap-2">
              <button onClick={createGroup} className="flex-1 rounded-lg bg-blue-600 py-2 text-sm font-bold text-white shadow">Create</button>
              <button onClick={() => setShowGroup(false)} className="flex-1 rounded-lg bg-gray-200 py-2 text-sm">Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}