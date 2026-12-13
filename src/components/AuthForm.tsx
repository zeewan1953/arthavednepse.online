"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { useAuth } from "@/lib/useAuth";
import { GOOGLE_CLIENT_ID, googleRedirectUri, hasGoogleClientId } from "@/lib/google-auth";

type Mode = "login" | "signup";
type Method = "email" | "mobile";

export default function AuthForm({ initialMode }: { initialMode: Mode }) {
  const router = useRouter();
  const auth = useAuth();

  const [mode, setMode] = useState<Mode>(initialMode);
  const [method, setMethod] = useState<Method>("email");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [mobile, setMobile] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);

  const googleBtnRef = useRef<HTMLDivElement>(null);
  const [googleReady, setGoogleReady] = useState(false);

  /* Keep the URL in step with the selected tab, without a page reload. */
  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setNotice(null);
    setOtpSent(false);
    setOtp("");
    setDevCode(null);
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", next === "login" ? "/login" : "/signup");
    }
  }

  /* ── Google sign-in (button sits at the bottom of the card) ── */
  useEffect(() => {
    if (!hasGoogleClientId() || !googleBtnRef.current) return;
    const init = () => {
      const w = window as unknown as { google?: any };
      if (!w.google?.accounts?.id) return;
      w.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        login_uri: googleRedirectUri(),
        callback: handleGoogleCredential,
        auto_select: false,
      });
      const el = googleBtnRef.current;
      if (el) {
        el.innerHTML = "";
        w.google.accounts.id.renderButton(el, {
          theme: "outline",
          size: "large",
          width: 300,
          text: mode === "signup" ? "signup_with" : "signin_with",
          shape: "rectangular",
          logo_alignment: "left",
        });
      }
      setGoogleReady(true);
    };
    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      init();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = init;
    document.head.appendChild(script);
  }, [mode]);

  function handleGoogleCredential(response: any) {
    setLoading(true);
    setError(null);
    fetch("/api/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential: response.credential }),
    })
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) {
          auth.login(j.user?.name ?? "", j.user?.email ?? "", "");
          router.push("/");
          router.refresh();
        } else setError(j.error ?? "Google login failed");
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }

  /* ── Email + password ── */
  async function submitEmail(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await fetch(mode === "signup" ? "/api/auth/signup" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const json = await res.json();
      if (!json.ok) {
        setError(json.error ?? "Something went wrong.");
        return;
      }
      auth.login(json.user?.name ?? name, json.user?.email ?? email, password);
      router.push("/");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  /* ── Mobile + OTP ── */
  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile }),
      });
      const json = await res.json();
      if (!json.ok) {
        setError(json.error ?? "Could not send the code.");
        return;
      }
      setOtpSent(true);
      setDevCode(json.devCode ?? null);
      setNotice(json.delivered ? `Code sent to ${json.mobile}.` : json.note ?? "Code created.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile, code: otp }),
      });
      const json = await res.json();
      if (!json.ok) {
        setError(json.error ?? "Could not verify the code.");
        return;
      }
      auth.login(json.user?.name ?? mobile, json.user?.email ?? mobile, "");
      router.push("/");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const tabClass = (active: boolean) =>
    `flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition ${
      active ? "bg-primary text-text-inverse shadow-sm" : "text-muted hover:text-foreground"
    }`;

  const chipClass = (active: boolean) =>
    `flex-1 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
      active ? "border-primary bg-primary/10 text-primary" : "border-border bg-surface text-muted hover:text-foreground"
    }`;

  const inputClass =
    "w-full rounded-lg border border-border bg-surface px-3 py-2.5 text-sm outline-none focus:border-primary";

  return (
    <div className="mx-auto mt-4 max-w-md">
      <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6">
        <div className="mb-4 flex items-center justify-center gap-2">
          <Logo size={36} />
        </div>

        {/* Tabs: Login | Create account */}
        <div className="mb-4 flex gap-1 rounded-xl border border-border bg-surface-2 p-1">
          <button type="button" onClick={() => switchMode("login")} className={tabClass(mode === "login")}>
            Login
          </button>
          <button type="button" onClick={() => switchMode("signup")} className={tabClass(mode === "signup")}>
            Create account
          </button>
        </div>

        {/* Method switch */}
        <div className="mb-4 flex gap-2">
          <button type="button" onClick={() => { setMethod("email"); setError(null); }} className={chipClass(method === "email")}>
            Email &amp; password
          </button>
          <button type="button" onClick={() => { setMethod("mobile"); setError(null); }} className={chipClass(method === "mobile")}>
            Mobile &amp; OTP
          </button>
        </div>

        {error && <div className="mb-3 rounded-lg bg-down-bg px-3 py-2 text-sm text-down">{error}</div>}
        {notice && !error && <div className="mb-3 rounded-lg bg-up-bg px-3 py-2 text-sm text-up">{notice}</div>}

        {method === "email" && (
          <form onSubmit={submitEmail} className="space-y-3">
            {mode === "signup" && (
              <input
                className={inputClass}
                placeholder="Full name (optional)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
              />
            )}
            <input
              className={inputClass}
              type="email"
              placeholder="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
            <input
              className={inputClass}
              type="password"
              placeholder={mode === "signup" ? "Password (at least 8 characters)" : "Password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              required
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-primary px-3 py-2.5 text-sm font-bold text-text-inverse disabled:opacity-60"
            >
              {loading ? "Please wait..." : mode === "signup" ? "Create account" : "Sign in"}
            </button>
          </form>
        )}

        {method === "mobile" && (
          <form onSubmit={otpSent ? verifyCode : sendCode} className="space-y-3">
            <input
              className={inputClass}
              type="tel"
              inputMode="numeric"
              placeholder="Mobile number (98XXXXXXXX)"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              autoComplete="tel"
              required
            />
            {otpSent && (
              <input
                className={inputClass}
                type="text"
                inputMode="numeric"
                placeholder="6 digit code"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                maxLength={6}
                required
              />
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-primary px-3 py-2.5 text-sm font-bold text-text-inverse disabled:opacity-60"
            >
              {loading ? "Please wait..." : otpSent ? "Verify code" : "Send code"}
            </button>
            {otpSent && (
              <button
                type="button"
                onClick={() => { setOtpSent(false); setOtp(""); setDevCode(null); setNotice(null); }}
                className="w-full text-xs font-semibold text-muted hover:text-foreground"
              >
                Use a different number
              </button>
            )}
            {devCode && (
              <p className="rounded-lg border border-dashed border-border px-3 py-2 text-center text-xs text-muted">
                Test code: <span className="font-bold text-foreground">{devCode}</span>
              </p>
            )}
          </form>
        )}

        {/* Google stays at the bottom */}
        <div className="mt-5 border-t border-border pt-4">
          <div className="mb-2 text-center text-[11px] font-medium uppercase tracking-wide text-muted">or</div>
          <div className="flex justify-center" ref={googleBtnRef} />
          {!googleReady && (
            <p className="text-center text-xs text-muted">
              Google sign-in is not configured. Set NEXT_PUBLIC_GOOGLE_CLIENT_ID.
            </p>
          )}
        </div>
      </div>

      <p className="mt-4 text-center text-xs text-muted">
        {mode === "signup" ? (
          <>Already have an account? <button onClick={() => switchMode("login")} className="font-semibold text-primary hover:underline">Sign in</button></>
        ) : (
          <>New here? <button onClick={() => switchMode("signup")} className="font-semibold text-primary hover:underline">Create account</button></>
        )}
      </p>
    </div>
  );
}
