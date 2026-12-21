"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";

// Every app section continues the 3D Market Universe dark brand and stars.
// Exceptions: auth pages (bare layout) and the zoom chart page (/chart),
// which keeps its own chart theme untouched.
const EXCLUDED_ROUTES = ["/login", "/signup"];

export default function CosmicRouteTheme() {
  const pathname = usePathname() ?? "/";
  const excluded = EXCLUDED_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(route + "/"),
  );
  const active = !excluded;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("cosmic-theme", active);
    return () => root.classList.remove("cosmic-theme");
  }, [active]);

  if (!active) return null;

  return (
    <>
      {/* Deep-space backdrop and twinkling stars behind the page */}
      <div className="cosmic-route-bg" aria-hidden="true">
        <div className="cosmic-route-stars cosmic-route-stars-a" />
        <div className="cosmic-route-stars cosmic-route-stars-b" />
        <div className="cosmic-route-stars cosmic-route-stars-c" />
      </div>
      {/* Soft star layer above the translucent panels so stars stay visible */}
      <div className="cosmic-route-stars-over" aria-hidden="true">
        <div className="cosmic-route-stars cosmic-route-stars-a" />
        <div className="cosmic-route-stars cosmic-route-stars-b" />
      </div>
    </>
  );
}
