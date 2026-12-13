const H = { "User-Agent": "Mozilla/5.0", Accept: "application/json" };
async function getj(url) {
  const r = await fetch(url, { headers: H });
  const t = await r.text();
  try { return JSON.parse(t); } catch { return t; }
}
const tree = await getj("https://huggingface.co/api/datasets/AnkitSanjyal/nepse-market-data/tree/main/bars_1m?recursive=true");
if (Array.isArray(tree)) {
  console.log("bars_1m files:", tree.length);
  for (const f of tree.slice(0, 5)) console.log(f.path, f.size);
  console.log("last:", tree[tree.length - 1]?.path, tree[tree.length - 1]?.size);
  const first = tree.find((f) => f.type === "file");
  if (first) {
    const url = `https://huggingface.co/datasets/AnkitSanjyal/nepse-market-data/resolve/main/${first.path}`;
    const r = await fetch(url, { headers: H });
    const sz = r.headers.get("content-length");
    console.log("sample file:", first.path, "status", r.status, "len", sz);
    // read first 500 chars only (may be parquet -> binary; just report)
    const buf = await r.arrayBuffer();
    console.log("magic:", new TextDecoder().decode(new Uint8Array(buf.slice(0, 4))), "bytes:", buf.byteLength);
  }
} else console.log("tree resp:", String(tree).slice(0, 300));

const fsTree = await getj("https://huggingface.co/api/datasets/AnkitSanjyal/nepse-market-data/tree/main/floorsheet?recursive=true");
if (Array.isArray(fsTree)) console.log("floorsheet files:", fsTree.length, fsTree[0]?.path, fsTree.length ? "" : "", fsTree[fsTree.length - 1]?.path);

const idx = await getj("https://huggingface.co/api/datasets/AnkitSanjyal/nepse-market-data/tree/main?recursive=true");
if (Array.isArray(idx)) {
  const dirs = [...new Set(idx.map((f) => f.path.split("/")[0]))];
  console.log("top dirs:", dirs.join(", "));
  for (const d of dirs) {
    const files = idx.filter((f) => f.path.startsWith(d + "/") && f.type === "file");
    console.log(d, "files:", files.length, "sample:", files[0]?.path);
  }
}
