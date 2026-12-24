"use client";
import { useEffect } from "react";

// Disabled in favor of the canonical navy/blue/white light financial dashboard
// design system defined in globals.css. Component is retained as a no-op so
// existing imports remain intact without changing routing or data paths.
export default function CosmicRouteTheme() {
  useEffect(() => {
    document.documentElement.classList.remove("cosmic-theme");
  }, []);

  return null;
}
