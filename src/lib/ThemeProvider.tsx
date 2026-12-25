"use client";
import { createContext, useContext } from "react";

type ThemeContextType = {
  dark: boolean;
  toggle: () => void;
};

const ThemeContext = createContext<ThemeContextType>({ dark: false, toggle: () => {} });

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Force the canonical light (navy/blue/white) theme everywhere. Dark mode is
  // disabled so the app never renders the black screen on any device.
  if (typeof document !== "undefined") {
    document.documentElement.classList.remove("dark");
    try { localStorage.removeItem("dari-sir-theme"); } catch { /* ignore */ }
  }

  return <ThemeContext.Provider value={{ dark: false, toggle: () => {} }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
