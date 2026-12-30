"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Logo } from "@/components/Logo";
import { useAuth } from "@/lib/useAuth";
import { GOOGLE_CLIENT_ID, hasGoogleClientId } from "@/lib/google-auth";

type Mode = "login" | "signup" | "reset";
type Step = "form" | "otp";
type ResetStep = "email" | "code" | "password" | "done";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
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
  const [step, setStep] = useState<Step>("form");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Form fields
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // OTP step
  // Password reset (email code)
  const [resetStep, setResetStep] = useState<ResetStep>("email");
  const [resetEmail, setResetEmail] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [maskedEmail, setMaskedEmail] = useState("");
  const [resetToken, setResetToken] = useState("");

  const [otpChannel, setOtpChannel] = useState<"email" | "sms">("email");
  const [otpEmail, setOtpEmail] = useState("");
  const [maskedTarget, setMaskedTarget] = useState("");
  const [otp, setOtp] = useState("");
  const [resendIn, setResendIn] = useState(0);

  const googleBtnRef = useRef<HTMLDivElement>(null);
  const [googleReady, setGoogleReady] = useState(false);

  function resetMessages() {
    setError(null);
    setNotice(null);
  }

  function switchMode(next: Mode) {
    setMode(next);
    setStep("form");
    setResetStep("email");
    setResetCode("");
    setNewPassword("");
    setResetToken("");
    resetMessages();
    setOtp("");
    setMaskedTarget("");
    setOtpEmail("");
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", next === "signup" ? "/signup" : "/login");
    }
  }

  /* Resend countdown */
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((v) => v - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  /* Google button */
  useEffect(() => {
    if (!hasGoogleClientId() || !googleBtnRef.current) return;
    const init = () => {
      const w = window as unknown as { google?: any };
      if (!w.google?.accounts?.id) return;
      w.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleGoogleCredential,
        auto_select: false,
        error_callback: (err: any) => {
          setError("Google sign-in blocked: " + (err?.message || err?.type || "origin not authorized"));
        },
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

  function finish(json: { user?: { name?: string; email?: string | null } }, fallbackName: string) {
    auth.login(json.user?.name ?? fallbackName, json.user?.email ?? null);
    // After the code check, go straight to the dashboard.
    router.push("/dashboard");
    router.refresh();
  }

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
        if (j.ok) finish(j, "");
        else setError(j.error ?? "Google sign-in failed. Please try again.");
      })
      .catch(() => setError("Google sign-in failed. Check your connection."))
      .finally(() => setLoading(false));
  }

  /** Step 1: password (login) or full details (signup). No session starts here. */
  async function submitForm(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    const cleanEmail = email.trim().toLowerCase();

    if (mode === "login") {
      if (!cleanEmail) return setError("Enter your email and password.");
    } else if (!EMAIL_RE.test(cleanEmail)) {
      return setError("Enter a valid email address.");
    }
    if (mode === "signup") {
      if (!name.trim()) return setError("Enter your full name.");
      if (!/^9[678]\d{8}$/.test(mobile.replace(/\D/g, "").replace(/^977/, ""))) {
        return setError("Enter a valid 10 digit mobile number.");
      }
      if (password.length < 8) return setError("Password must be at least 8 characters.");
    }

    setLoading(true);
    try {
      const res = await fetch(mode === "signup" ? "/api/auth/signup" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email: cleanEmail,
          password,
          mobile: mode === "signup" ? mobile : undefined,
        }),
      });
      const json = await res.json();
      if (!json.ok) return setError(json.error ?? "Something went wrong. Please try again.");

      if (json.step === "otp") {
        const channel = json.channel === "sms" ? "sms" : "email";
        setOtpChannel(channel);
        if (channel === "email") {
          setOtpEmail(String(json.email ?? cleanEmail));
          setMaskedTarget(json.maskedEmail ?? "");
        } else {
          if (json.mobile) setMobile(String(json.mobile));
          setMaskedTarget(json.maskedMobile ?? "");
        }
        setOtp("");
        setStep("otp");
        setResendIn(60);
        const shown = channel === "email" ? json.maskedEmail : json.maskedMobile;
        setNotice(json.delivered ? `Code sent to ${shown}.` : json.note ?? "New code created.");
        return;
      }

      finish(json, cleanEmail);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  /** Step 2: the code. This is the only call that starts a session. */
  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    if (otp.length !== 6) return setError("Enter the 6 digit code.");

    setLoading(true);
    try {
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(otpChannel === "email" ? { email: otpEmail, code: otp } : { mobile, code: otp }),
      });
      const json = await res.json();
      if (!json.ok) return setError(json.error ?? "Could not verify the code.");
      finish(json, email || otpEmail || mobile);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function resendCode() {
    resetMessages();
    setLoading(true);
    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(otpChannel === "email" ? { email: otpEmail } : { mobile }),
      });
      const json = await res.json();
      if (!json.ok) return setError(json.error ?? "Could not send a new code.");
      const shown = otpChannel === "email" ? json.maskedEmail : json.maskedMobile;
      setMaskedTarget(shown ?? maskedTarget);
      setResendIn(60);
      setNotice(json.delivered ? `New code sent to ${shown}.` : json.note ?? "New code created.");
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  /* ── Password reset. Step 1: email. Step 2: code. Step 3: new password. */
  async function requestResetCode(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    const clean = resetEmail.trim().toLowerCase();
    if (!EMAIL_RE.test(clean)) return setError("Enter a valid email address.");

    setLoading(true);
    try {
      const res = await fetch("/api/auth/password/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: clean }),
      });
      const json = await res.json();
      if (!json.ok) return setError(json.error ?? "Could not send the code.");
      setMaskedEmail(json.maskedEmail ?? clean);
      setResetCode("");
      setResetToken("");
      setResetStep("code");
      setNotice(`A 6 digit code is sent to ${json.maskedEmail ?? clean}. Check your email inbox.`);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  /** Step 2: check the code from the email. Only then can a new password be set. */
  async function verifyResetCode(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    if (resetCode.length !== 6) return setError("Enter the 6 digit code from the email.");

    setLoading(true);
    try {
      const res = await fetch("/api/auth/password/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resetEmail.trim().toLowerCase(), code: resetCode }),
      });
      const json = await res.json();
      if (!json.ok) return setError(json.error ?? "Could not check the code.");
      setResetToken(json.resetToken ?? "");
      setResetCode("");
      setNewPassword("");
      setResetStep("password");
      setNotice("Code accepted. Now set your new password.");
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  /** Step 3: save the new password with the verified reset token. */
  async function submitNewPassword(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    if (!resetToken) return setError("First verify the code from your email.");
    if (newPassword.length < 8) return setError("Password must be at least 8 characters.");

    setLoading(true);
    try {
      const res = await fetch("/api/auth/password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resetEmail.trim().toLowerCase(), resetToken, password: newPassword }),
      });
      const json = await res.json();
      if (!json.ok) return setError(json.error ?? "Could not change the password.");
      setEmail(resetEmail.trim().toLowerCase());
      setPassword("");
      setNewPassword("");
      setResetCode("");
      setResetToken("");
      setResetStep("done");
      setError(null);
      setNotice(null);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const inputBase =
    "w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus:border-primary focus:ring-2 focus:ring-primary/20";
  const primaryBtn =
    "flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-text-inverse transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <div className="mx-auto w-full max-w-5xl px-1 py-2">
      <div className="grid overflow-hidden rounded-3xl border border-border bg-surface shadow-xl">
        {/* Brand panel (desktop) */}
        <div className="relative hidden flex-col justify-between bg-gradient-to-br from-[#0b3d24] via-[#0f6b2f] to-[#0b2f5e] p-10 text-white">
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

        {/* Form panel */}
        <div className="p-5">
          <div className="mb-6 flex justify-center">
            <Logo size={34} />
          </div>

          {mode === "reset" ? (
            <>
              <h1 className="text-xl font-bold tracking-tight text-foreground">Reset your password</h1>
              <p className="mt-1 text-sm text-muted">
                {resetStep === "email"
                  ? "Enter your account email. We send a one time code to it."
                  : resetStep === "code"
                    ? "Enter the code from your email. You can set a new password only after this check."
                    : resetStep === "password"
                      ? "Code accepted. Set your new password."
                      : "Your new password is saved. Old devices are signed out."}
              </p>

              {error && (
                <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-down/30 bg-down-bg px-3 py-2.5 text-sm text-down">
                  <span className="mt-0.5 text-xs">⚠</span>
                  <span>{error}</span>
                </div>
              )}
              {notice && !error && (
                <div className="mt-4 rounded-xl border border-up/30 bg-up-bg px-3 py-2.5 text-sm text-up">{notice}</div>
              )}

              {resetStep === "email" ? (
                <form onSubmit={requestResetCode} className="mt-5 space-y-4">
                  <Field label="Email address">
                    <input
                      className={inputBase}
                      type="email"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="you@example.com"
                      autoComplete="email"
                      required
                    />
                  </Field>
                  <button type="submit" disabled={loading} className={primaryBtn}>
                    {loading && (
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-text-inverse/40 border-t-text-inverse" />
                    )}
                    {loading ? "Sending..." : "Send reset code"}
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    className="w-full text-center text-xs font-semibold text-muted hover:text-foreground"
                  >
                    ← Back to sign in
                  </button>
                </form>
              ) : resetStep === "code" ? (
                <form onSubmit={verifyResetCode} className="mt-5 space-y-4">
                  <p className="text-sm text-muted">
                    Code sent to <span className="font-semibold text-foreground">{maskedEmail}</span>. Do not put a new password here.
                  </p>
                  <Field label="6 digit code">
                    <input
                      className={`${inputBase} text-center text-xl font-bold tracking-[0.5em]`}
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="000000"
                      maxLength={6}
                      autoFocus
                      required
                    />
                  </Field>
                  <button type="submit" disabled={loading || resetCode.length !== 6} className={primaryBtn}>
                    {loading && (
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-text-inverse/40 border-t-text-inverse" />
                    )}
                    {loading ? "Checking..." : "Verify code"}
                  </button>
                  <div className="flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setResetStep("email");
                        setResetCode("");
                        setResetToken("");
                        resetMessages();
                      }}
                      className="font-semibold text-muted hover:text-foreground"
                    >
                      ← Change email
                    </button>
                    <button type="button" onClick={requestResetCode} disabled={loading} className="font-semibold text-primary hover:underline disabled:text-muted">
                      Send new code
                    </button>
                  </div>
                </form>
              ) : resetStep === "password" ? (
                <form onSubmit={submitNewPassword} className="mt-5 space-y-4">
                  <p className="text-sm text-muted">
                    Code verified for <span className="font-semibold text-foreground">{maskedEmail}</span>. Now set your new password.
                  </p>
                  <Field label="New password">
                    <div className="relative">
                      <input
                        className={`${inputBase} pr-16`}
                        type={showPassword ? "text" : "password"}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        autoComplete="new-password"
                        autoFocus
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
                  <button type="submit" disabled={loading} className={primaryBtn}>
                    {loading && (
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-text-inverse/40 border-t-text-inverse" />
                    )}
                    {loading ? "Saving..." : "Set new password"}
                  </button>
                </form>
              ) : (
                <div className="mt-6 space-y-4">
                  <div className="rounded-xl border border-up/30 bg-up-bg px-4 py-3 text-sm text-up">
                    Password changed. Sign in with your new password.
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEmail(resetEmail.trim().toLowerCase());
                      setPassword("");
                      switchMode("login");
                    }}
                    className={primaryBtn}
                  >
                    Go to sign in
                  </button>
                </div>
              )}
            </>
          ) : step === "form" ? (
            <>
              <h1 className="text-xl font-bold tracking-tight text-foreground">
                {mode === "login" ? "Sign in" : "Create your account"}
              </h1>
              <p className="mt-1 text-sm text-muted">
                {mode === "login"
                  ? "Enter your email and password. We then send a code to your email."
                  : "Fill in your details. We then send a code to your email."}
              </p>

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

              {error && (
                <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-down/30 bg-down-bg px-3 py-2.5 text-sm text-down">
                  <span className="mt-0.5 text-xs">⚠</span>
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={submitForm} className="mt-5 space-y-4">
                {mode === "signup" && (
                  <Field label="Full name">
                    <input
                      className={inputBase}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ram Bahadur Thapa"
                      autoComplete="name"
                      required
                    />
                  </Field>
                )}

                <Field label={mode === "signup" ? "Email address" : "Email or username"}>
                  <input
                    className={inputBase}
                    type={mode === "signup" ? "email" : "text"}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete={mode === "signup" ? "email" : "username"}
                    required
                  />
                </Field>

                {mode === "signup" && (
                  <Field label="Mobile number">
                    <input
                      className={`${inputBase} tracking-wide`}
                      type="tel"
                      inputMode="numeric"
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
                      placeholder="98XXXXXXXX"
                      autoComplete="tel"
                      required
                    />
                  </Field>
                )}

                <Field label="Password">
                  <div className="relative">
                    <input
                      className={`${inputBase} pr-16`}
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

                {mode === "login" && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => switchMode("reset")}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                )}

                {mode === "signup" && (
                  <p className="text-[11px] leading-relaxed text-muted">
                    Your account opens only after you enter the code we send to this email address.
                  </p>
                )}

                <button type="submit" disabled={loading} className={primaryBtn}>
                  {loading && (
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-text-inverse/40 border-t-text-inverse" />
                  )}
                  {loading
                    ? "Please wait..."
                    : mode === "signup"
                      ? "Create account and send code"
                      : "Continue"}
                </button>
              </form>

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
            </>
          ) : (
            /* ── OTP step ── */
            <>
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-sm font-extrabold tracking-wide text-primary">
                OTP
              </div>
              <h1 className="mt-4 text-xl font-bold tracking-tight text-foreground">Enter your code</h1>
              <p className="mt-1 text-sm text-muted">
                We sent a 6 digit code to your {otpChannel === "email" ? "email" : "mobile"}{" "}
                <span className="font-semibold text-foreground">{maskedTarget}</span>. Your account opens only after this check.
              </p>

              {error && (
                <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-down/30 bg-down-bg px-3 py-2.5 text-sm text-down">
                  <span className="mt-0.5 text-xs">⚠</span>
                  <span>{error}</span>
                </div>
              )}
              {notice && !error && (
                <div className="mt-4 rounded-xl border border-up/30 bg-up-bg px-3 py-2.5 text-sm text-up">{notice}</div>
              )}

              <form onSubmit={submitCode} className="mt-5 space-y-4">
                <Field label="6 digit code">
                  <input
                    className={`${inputBase} text-center text-xl font-bold tracking-[0.5em]`}
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                    maxLength={6}
                    autoFocus
                    required
                  />
                </Field>

                <button type="submit" disabled={loading || otp.length !== 6} className={primaryBtn}>
                  {loading && (
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-text-inverse/40 border-t-text-inverse" />
                  )}
                  {loading ? "Checking..." : "Verify and sign in"}
                </button>

                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setStep("form");
                      setOtp("");
                      resetMessages();
                    }}
                    className="font-semibold text-muted hover:text-foreground"
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    onClick={resendCode}
                    disabled={loading || resendIn > 0}
                    className="font-semibold text-primary hover:underline disabled:text-muted disabled:no-underline"
                  >
                    {resendIn > 0 ? `Resend in ${resendIn}s` : "Resend code"}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
