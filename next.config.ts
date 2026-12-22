import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow the local dev server to serve HMR/client resources on 127.0.0.1.
  // Next 16 blocks these dev resources by default, which stops hydration.
  allowedDevOrigins: ["127.0.0.1"],
  // Brotli/gzip for server responses (default, stated for clarity).
  compress: true,
  // Modern image formats for next/image; existing <img> assets are unchanged.
  images: { formats: ["image/avif", "image/webp"] },
  // @rumess/nepse-api loads .wasm and .json data files from disk and must not
  // be bundled by Next — keep it external so it runs as a normal Node module.
  serverExternalPackages: ["@rumess/nepse-api", "@libsql/client", "nodemailer", "better-sqlite3", "pg", "bindings", "file-uri-to-path"],
  turbopack: {
    root: import.meta.dirname,
  },
  experimental: {
    // Split barrel-file imports per module so one page never pulls a whole
    // charting library into the first bundle. Behaviour is unchanged.
    optimizePackageImports: ["lightweight-charts", "chart.js", "react-chartjs-2"],
  },
  // ── Cache policy (HTML vs. static) ───────────────────────────────────────
  // /_next/static/* is content-hashed by Next and already served with
  // "public, max-age=31536000, immutable" — overriding it only breaks dev, so
  // it is left to Next. The HTML document must revalidate, so a new deployment
  // is picked up at once and old JavaScript/CSS chunks are never mixed with new
  // HTML.
  async headers() {
    return [
      {
        source: "/:path*.(webp|png|jpg|jpeg|svg|ico|woff2|woff|ttf)",
        headers: [
          { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" },
        ],
      },
      {
        source: "/manifest.json",
        headers: [{ key: "Cache-Control", value: "public, max-age=3600" }],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        // Only HTML documents. API routes set their own data-type policy and
        // assets keep the long-lived rules above.
        source: "/((?!api|_next|.*\\.(?:webp|png|jpg|jpeg|svg|ico|woff2|woff|ttf|json|txt|xml)$).*)",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, s-maxage=0, must-revalidate" },
        ],
      },
    ];
  },
};

export default nextConfig;
