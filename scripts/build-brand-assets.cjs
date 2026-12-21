const fs = require("node:fs");
const sharp = require("sharp");
const source = "assets/brand/Arthaved Nepse Market Logo (2).png";
const dir = "public/";
async function main() {
  // Crop the transparent margins of the supplied wordmark.
  const wordmark = await sharp(source).extract({ left: 100, top: 195, width: 1585, height: 440 }).png().toBuffer();
  await sharp(wordmark).resize({ width: 900 }).webp({ quality: 92, alphaQuality: 100 }).toFile(dir + "arthaved-nepse-market-logo.webp");
  fs.copyFileSync(dir + "arthaved-nepse-market-logo.webp", dir + "arthaved-nepse-logo.webp");
  await sharp(wordmark).resize({ width: 1200 }).png().toFile(dir + "arthaved-nepse-logo.png");
  // Keep the original chart emblem and arrow, excluding the wordmark.
  const mask = Buffer.from('<svg width="600" height="440"><path fill="white" d="M0 0H600V118H505V440H0Z"/></svg>');
  const mark = await sharp(source).extract({ left: 100, top: 195, width: 600, height: 440 })
    .ensureAlpha().composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
  await sharp(mark).resize({ width: 300 }).webp({ quality: 92, alphaQuality: 100 }).toFile(dir + "arthaved-nepse-mark.webp");
  for (const size of [32, 64, 180, 192, 512]) {
    const inset = Math.round(size * 0.12);
    const icon = await sharp(mark).resize(size - 2 * inset, size - 2 * inset, { fit: "contain", background: "#00000000" }).png().toBuffer();
    const bg = Buffer.from('<svg width="' + size + '" height="' + size + '"><rect width="100%" height="100%" rx="' + Math.round(size * .18) + '" fill="#f4f8ff"/></svg>');
    const names = {32:"favicon-32.png",64:"favicon-64.png",180:"apple-touch-icon-180.png",192:"icon-192.png",512:"icon-512.png"};
    await sharp(bg).composite([{ input: icon, left: inset, top: inset }]).png().toFile(dir + names[size]);
  }
  const png = fs.readFileSync(dir + "favicon-64.png");
  const header = Buffer.alloc(22);
  header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4);
  header[6] = 64; header[7] = 64; header.writeUInt16LE(1, 10); header.writeUInt16LE(32, 12);
  header.writeUInt32LE(png.length, 14); header.writeUInt32LE(22, 18);
  const ico = Buffer.concat([header, png]);
  fs.writeFileSync(dir + "favicon.ico", ico);
  fs.writeFileSync("src/app/favicon.ico", ico);
}
main().catch(e => { console.error(e); process.exitCode = 1; });

