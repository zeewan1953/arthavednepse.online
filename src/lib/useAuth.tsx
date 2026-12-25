"use client";
import { useState, useCallback, useEffect, createContext, useContext } from "react";

export type UserProfile = {
  name: string;
  email: string | null;
  mobile?: string | null;
  loggedInAt: string;
};

type AuthCtx = {
  user: UserProfile | null;
  ready: boolean;
  login: (name: string, email: string | null, _password?: string) => void;
  signup: (name: string, email: string | null, _password?: string) => void;
  logout: () => Promise<void>;
  updateProfile: (fields: Partial<Pick<UserProfile, "name" | "email">>) => void;
  changePassword: () => { ok: boolean; error?: string };
};

const KEY = "dari-sir-user";
const Ctx = createContext<AuthCtx>({
  user: null,
  ready: false,
  login: () => {},
  signup: () => {},
  logout: async () => {},
  updateProfile: () => {},
  changePassword: () => ({ ok: false, error: "Not available" }),
});

/** Remove every trace of the login from this browser. */
export function clearStoredAuth() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem("token");
    localStorage.removeItem("auth");
    sessionStorage.clear();
  } catch {
    // storage may be blocked
  }
}

/** True when the app runs as an installed app (PWA / webview). */
function isInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches;
  const iosStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  const inWebview = /; wv\)/.test(navigator.userAgent) || /ArthavedNepseApp/i.test(navigator.userAgent);
  return Boolean(standalone || iosStandalone || inWebview);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [ready, setReady] = useState(false);

  /* The server session is the source of truth. */
  useEffect(() => {
    let alive = true;
    fetch("/api/auth/session", { cache: "no-store", credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive) return;
        if (j?.ok) {
          const u: UserProfile = { ...j.user, loggedInAt: new Date().toISOString() };
          setUser(u);
          try {
            localStorage.setItem(KEY, JSON.stringify(u));
          } catch {}
        } else {
          clearStoredAuth();
          setUser(null);
        }
      })
      .catch(() => {})
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, []);

  const login = useCallback((name: string, email: string | null, _password?: string) => {
    const u: UserProfile = { name, email, loggedInAt: new Date().toISOString() };
    setUser(u);
    try {
      localStorage.setItem(KEY, JSON.stringify(u));
    } catch {}
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST", cache: "no-store" });
    } catch {
      // continue with the local cleanup anyway
    }
    clearStoredAuth();
    setUser(null);

    if (typeof window === "undefined") return;

    if (isInstalledApp()) {
      // Installed app: try to close the app window first.
      window.close();
      // Browsers may refuse; fall back to a clean reload of the login page.
      setTimeout(() => window.location.replace("/login"), 60);
      return;
    }

    // Web app: replace the history entry so Back does not reopen the dashboard.
    window.location.replace("/login");
    setTimeout(() => window.location.reload(), 120);
  }, []);

  const updateProfile = useCallback((fields: Partial<Pick<UserProfile, "name" | "email">>) => {
    setUser((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, ...fields };
      try {
        localStorage.setItem(KEY, JSON.stringify(updated));
      } catch {}
      return updated;
    });
  }, []);

  const changePassword = useCallback(() => ({ ok: false, error: "Change password is not available yet." }), []);

  return (
    <Ctx.Provider value={{ user, ready, login, signup: login, logout, updateProfile, changePassword }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  return useContext(Ctx);
}
