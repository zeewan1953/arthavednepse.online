import { NextRequest, NextResponse } from "next/server";
import { verifySessionToken } from "@/lib/session-token";
import { verifyTermsToken } from "@/lib/terms-cookie";
import { CURRENT_TERMS_VERSION } from "@/lib/terms";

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

  // Terms & Conditions gate: a signed-in user who has not accepted the current
  // version is sent to /terms before any protected page opens.
  const termsAllowed = pathname === "/terms" || pathname.startsWith("/terms/");
  if (!termsAllowed) {
    const termsToken = req.cookies.get("an_terms")?.value;
    const terms = await verifyTermsToken(termsToken);
    if (!terms || terms.uid !== session.uid || terms.version !== CURRENT_TERMS_VERSION) {
      const url = req.nextUrl.clone();
      url.pathname = "/terms";
      url.search = "";
      if (pathname !== "/") url.searchParams.set("next", pathname + search);
      return NextResponse.redirect(url);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
