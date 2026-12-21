import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow the local dev server to serve HMR/client resources on 127.0.0.1.
  // Next 16 blocks these dev resources by default, which stops hydration.
  allowedDevOrigins: ["127.0.0.1"],
  // @rumess/nepse-api loads .wasm and .json data files from disk and must not
  // be bundled by Next — keep it external so it runs as a normal Node module.
  serverExternalPackages: ["@rumess/nepse-api", "@libsql/client", "nodemailer", "better-sqlite3", "pg", "bindings", "file-uri-to-path"],
  turbopack: {
    root: import.meta.dirname,
  },
};

export default nextConfig;
