// Build brand assets for Arthaved Nepse from the supplied logo image.
// Source: .cloud-attachments/62d89451098c3183c5bd5c784c5a131c4d7361862f6a6953018144eccdde3021.webp (white background)
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const SRC = path.resolve("../.cloud-attachments/62d89451098c3183c5bd5c784c5a131c4d7361862f6a6953018144eccdde3021.webp");
const OUT = path.resolve("public");
if (!fs.existsSync(SRC)) { console.error("missing source", SRC); process.exit(1); }

const meta = await sharp(SRC).metadata();
console.log("source", meta.width, "x", meta.height, meta.format);

// 1) Full lockup, trimmed of white margins -> webp + png
await sharp(SRC)
  .trim({ threshold: 12 })
  .resize({ width: 1200, withoutEnlargement: false, kernel: "lanczos3" })
  .webp({ quality: 92 })
  .toFile(path.join(OUT, "arthaved-nepse-logo.webp"));
await sharp(SRC)
  .trim({ threshold: 12 })
  .resize({ width: 900 })
  .webp({ quality: 92 })
  .toFile(path.join(OUT, "arthaved-nepse-market-logo.webp"));
await sharp(SRC)
  .trim({ threshold: 12 })
  .resize({ width: 1200 })
  .png({ compressionLevel: 9 })
  .toFile(path.join(OUT, "arthaved-nepse-logo.png"));

// 2) Mark only: trim first, then take the left half, then trim again
const trimmed = await sharp(SRC).trim({ threshold: 12 }).png().toBuffer();
const tm0 = await sharp(trimmed).metadata();
const half = await sharp(trimmed)
  .extract({ left: 0, top: 0, width: Math.round(tm0.width * 0.45), height: tm0.height })
  .trim({ threshold: 12 })
  .png()
  .toBuffer();

const mark = sharp(half);
const m = await mark.metadata();
console.log("mark", m.width, "x", m.height);

await sharp(half).resize({ width: 512, fit: "inside" }).webp({ quality: 92 }).toFile(path.join(OUT, "arthaved-nepse-mark.webp"));

// 3) Icons: mark centred on white square with padding
async function icon(size, file, pad = 0.08) {
  const inner = Math.round(size * (1 - pad * 2));
  const mh = await sharp(half).resize({ width: inner, height: inner, fit: "inside" }).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } })
    .composite([{ input: mh, gravity: "center" }])
    .png({ compressionLevel: 9 })
    .toFile(path.join(OUT, file));
  console.log("wrote", file, size);
}
await icon(32, "favicon-32.png", 0.04);
await icon(64, "favicon-64.png", 0.05);
await icon(180, "apple-touch-icon-180.png", 0.1);
await icon(512, "icon-512.png", 0.1);
await icon(192, "icon-192.png", 0.1);

// 4) Replace the old brand svg used by docs
fs.writeFileSync(
  path.join(OUT, "axion-logo.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600" viewBox="0 0 1200 600"><image href="/arthaved-nepse-logo.png" width="1200" height="600"/></svg>\n`
);
console.log("done");
