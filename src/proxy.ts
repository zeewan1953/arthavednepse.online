import { NextRequest, NextResponse } from "next/server";
import { verifySessionToken } from "@/lib/session-token";

const SESSION_COOKIE = "an_session";

/** Pages anyone may open. Everything else needs a session. */
const PUBLIC_PAGES = ["/login", "/signup"];

/** Path prefixes served without a page session (APIs, assets, files). */
const PUBLIC_PREFIXES = [
  "/api/",
  "/_next/",
  "/_vercel/",
  "/favicon",
  "/icon-",
  "/apple-touch-icon",
  "/arthaved-nepse",
  "/manifest",
  "/robots.txt",
  "/sitemap.xml",
  "/sw.js",
];

function isPublic(pathname: string): boolean {
  if (pathname.startsWith("/admin")) return true;
  if (PUBLIC_PAGES.includes(pathname)) return true;
  if (PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))) return true;
  // Static files with an extension (png, svg, webp, css, js...)
  return /\.[a-z0-9]{2,5}$/i.test(pathname);
}

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const session = await verifySessionToken(token);

  if (isPublic(pathname)) {
    // A signed-in person on /login or /signup goes to the dashboard.
    if (session && PUBLIC_PAGES.includes(pathname)) {
      const url = req.nextUrl.clone();
      url.pathname = "/";
      url.search = "";
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }

  if (!session) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }

  // Terms are shown as a banner on the dashboard, so signed-in users always
  // reach their page without a redirect.
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
