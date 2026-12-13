"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Logo } from "@/components/Logo";
import { useAuth } from "@/lib/useAuth";
import { GOOGLE_CLIENT_ID, googleRedirectUri, hasGoogleClientId } from "@/lib/google-auth";

type Mode = "login" | "signup";
type Method = "email" | "mobile";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">{label}</span>
      {children}
    </label>
  );
}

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
  const [showPassword, setShowPassword] = useState(false);

  const [mobile, setMobile] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);

  const googleBtnRef = useRef<HTMLDivElement>(null);
  const [googleReady, setGoogleReady] = useState(false);

  function resetMessages() {
    setError(null);
    setNotice(null);
  }

  function switchMode(next: Mode) {
    setMode(next);
    resetMessages();
    setOtpSent(false);
    setOtp("");
    setDevCode(null);
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", next === "login" ? "/login" : "/signup");
    }
  }

  function switchMethod(next: Method) {
    setMethod(next);
    resetMessages();
    setOtpSent(false);
    setOtp("");
    setDevCode(null);
  }

  /* Google button (kept at the bottom of the card) */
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
          width: 320,
          text: mode === "signup" ? "signup_with" : "signin_with",
          shape: "pill",
          logo_alignment: "center",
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
    resetMessages();
    fetch("/api/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential: response.credential }),
    })
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) {
          auth.login(j.user?.name ?? "", j.user?.email ?? null);
          router.push("/");
          router.refresh();
        } else setError(j.error ?? "Google sign-in failed. Please try again.");
      })
      .catch(() => setError("Google sign-in failed. Check your connection."))
      .finally(() => setLoading(false));
  }

  async function submitEmail(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(cleanEmail)) return setError("Enter a valid email address.");
    if (mode === "signup" && password.length < 8) return setError("Password must be at least 8 characters.");

    setLoading(true);
    try {
      const res = await fetch(mode === "signup" ? "/api/auth/signup" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email: cleanEmail, password }),
      });
      const json = await res.json();
      if (!json.ok) return setError(json.error ?? "Something went wrong. Please try again.");
      auth.login(json.user?.name ?? name, json.user?.email ?? cleanEmail);
      router.push("/");
      router.refresh();
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile }),
      });
      const json = await res.json();
      if (!json.ok) return setError(json.error ?? "Could not send the code.");
      setOtpSent(true);
      setDevCode(json.devCode ?? null);
      setNotice(json.delivered ? `Code sent to ${json.mobile}.` : json.note ?? "Code created.");
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    if (otp.length !== 6) return setError("Enter the 6 digit code.");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile, code: otp }),
      });
      const json = await res.json();
      if (!json.ok) return setError(json.error ?? "Could not verify the code.");
      auth.login(json.user?.name ?? mobile, json.user?.email ?? null);
      router.push("/");
      router.refresh();
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const inputBase =
    "w-full rounded-xl border bg-surface px-3.5 py-2.5 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus:border-primary focus:ring-2 focus:ring-primary/20";

  return (
    <div className="mx-auto w-full max-w-5xl px-1 py-2 sm:px-0 sm:py-6">
      <div className="grid overflow-hidden rounded-3xl border border-border bg-surface shadow-xl lg:grid-cols-[1.05fr_1fr]">
        {/* ── Brand panel (desktop only) ── */}
        <div className="relative hidden flex-col justify-between bg-gradient-to-br from-[#0b3d24] via-[#0f6b2f] to-[#0b2f5e] p-10 text-white lg:flex">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/arthaved-nepse-mark.webp" alt="" height={44} style={{ height: 44, width: "auto" }} />
            <div className="leading-tight">
              <div className="text-lg font-extrabold tracking-tight">
                <span className="text-[#7ef0a8]">ARTHAVED</span> <span className="text-[#93c5fd]">NEPSE</span>
              </div>
              <div className="text-[11px] uppercase tracking-[0.18em] text-white/60">Nepal Stock Exchange</div>
            </div>
          </div>

          <div className="max-w-sm">
            <h2 className="text-2xl font-bold leading-snug">Smart analysis. Clear decisions.</h2>
            <p className="mt-3 text-sm leading-relaxed text-white/70">
              Live market watch, charts, broker flow and paper trading — in one place.
            </p>
            <ul className="mt-6 space-y-2.5 text-sm text-white/80">
              {["Live market and index", "Charts for every listed stock", "Broker flow and signals"].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <span className="grid h-4 w-4 place-items-center rounded-full bg-[#7ef0a8]/20 text-[9px] text-[#7ef0a8]">✓</span>
                  {t}
                </li>
              ))}
            </ul>
          </div>

          <p className="text-[11px] text-white/40">Provided by Zeewan Gadtaula</p>
        </div>

        {/* ── Form panel ── */}
        <div className="p-5 sm:p-8 lg:p-10">
          <div className="mb-6 flex justify-center lg:hidden">
            <Logo size={34} />
          </div>

          <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            {mode === "login" ? "Sign in" : "Create your account"}
          </h1>
          <p className="mt-1 text-sm text-muted">
            {mode === "login" ? "Use your email or mobile number." : "Start with email, or use your mobile number."}
          </p>

          {/* Tabs */}
          <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1">
            {(["login", "signup"] as Mode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => switchMode(m)}
                className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${
                  mode === m ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"
                }`}
              >
                {m === "login" ? "Login" : "Create account"}
              </button>
            ))}
          </div>

          {/* Method */}
          <div className="mt-4 flex gap-2">
            {([
              ["email", "Email & password"],
              ["mobile", "Mobile & OTP"],
            ] as [Method, string][]).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => switchMethod(m)}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                  method === m
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted hover:border-primary/40 hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {error && (
            <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-down/30 bg-down-bg px-3 py-2.5 text-sm text-down">
              <span className="mt-0.5 text-xs">⚠</span>
              <span>{error}</span>
            </div>
          )}
          {notice && !error && (
            <div className="mt-4 rounded-xl border border-up/30 bg-up-bg px-3 py-2.5 text-sm text-up">{notice}</div>
          )}

          {/* Email form */}
          {method === "email" && (
            <form onSubmit={submitEmail} className="mt-5 space-y-4">
              {mode === "signup" && (
                <Field label="Full name (optional)">
                  <input
                    className={`${inputBase} border-border`}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ram Bahadur"
                    autoComplete="name"
                  />
                </Field>
              )}
              <Field label="Email address">
                <input
                  className={`${inputBase} border-border`}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  required
                />
              </Field>
              <Field label="Password">
                <div className="relative">
                  <input
                    className={`${inputBase} border-border pr-16`}
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-[11px] font-semibold text-muted hover:text-foreground"
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
              </Field>

              <button
                type="submit"
                disabled={loading}
                className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-text-inverse transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading && (
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-text-inverse/40 border-t-text-inverse" />
                )}
                {loading ? "Please wait..." : mode === "signup" ? "Create account" : "Sign in"}
              </button>
            </form>
          )}

          {/* Mobile form */}
          {method === "mobile" && (
            <form onSubmit={otpSent ? verifyCode : sendCode} className="mt-5 space-y-4">
              <Field label="Mobile number">
                <input
                  className={`${inputBase} border-border tracking-wide`}
                  type="tel"
                  inputMode="numeric"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="98XXXXXXXX"
                  autoComplete="tel"
                  required
                />
              </Field>

              {otpSent && (
                <Field label="6 digit code">
                  <input
                    className={`${inputBase} border-border text-center text-lg font-bold tracking-[0.5em]`}
                    type="text"
                    inputMode="numeric"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                    maxLength={6}
                    required
                  />
                </Field>
              )}

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-text-inverse transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading && (
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-text-inverse/40 border-t-text-inverse" />
                )}
                {loading ? "Please wait..." : otpSent ? "Verify code" : "Send code"}
              </button>

              {otpSent && (
                <button
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setOtp("");
                    setDevCode(null);
                    resetMessages();
                  }}
                  className="w-full text-xs font-semibold text-muted hover:text-foreground"
                >
                  Use a different number
                </button>
              )}

              {devCode && (
                <p className="rounded-xl border border-dashed border-border px-3 py-2 text-center text-xs text-muted">
                  Test code: <span className="font-bold text-foreground">{devCode}</span>
                </p>
              )}
            </form>
          )}

          {/* Google stays at the bottom */}
          <div className="mt-7">
            <div className="flex items-center gap-3">
              <span className="h-px flex-1 bg-border" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">or continue with</span>
              <span className="h-px flex-1 bg-border" />
            </div>
            <div className="mt-4 flex justify-center" ref={googleBtnRef} />
            {!googleReady && (
              <p className="mt-2 text-center text-xs text-muted">
                Google sign-in is not configured. Set NEXT_PUBLIC_GOOGLE_CLIENT_ID.
              </p>
            )}
          </div>

          <p className="mt-6 text-center text-xs text-muted">
            {mode === "signup" ? (
              <>
                Already have an account?{" "}
                <button onClick={() => switchMode("login")} className="font-semibold text-primary hover:underline">
                  Sign in
                </button>
              </>
            ) : (
              <>
                New here?{" "}
                <button onClick={() => switchMode("signup")} className="font-semibold text-primary hover:underline">
                  Create account
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
