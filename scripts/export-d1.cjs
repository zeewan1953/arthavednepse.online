// Export a local SQLite database to a D1-compatible SQL file.
// Usage: node scripts/export-d1.cjs <dbPath> <outSqlPath> [--schema-only] [--tables=a,b]
const fs = require("fs");
const Database = require("better-sqlite3");

const [dbPath, outPath, ...rest] = process.argv.slice(2);
if (!dbPath || !outPath) {
  console.error("Usage: node scripts/export-d1.cjs <dbPath> <outSqlPath> [--schema-only] [--tables=a,b]");
  process.exit(1);
}
const schemaOnly = rest.includes("--schema-only");
const tablesArg = rest.find((a) => a.startsWith("--tables="));
const onlyTables = tablesArg ? tablesArg.slice("--tables=".length).split(",").map((s) => s.trim()).filter(Boolean) : null;
const skipArg = rest.find((a) => a.startsWith("--skip="));
const skipTables = skipArg ? skipArg.slice("--skip=".length).split(",").map((s) => s.trim()).filter(Boolean) : [];

const db = new Database(dbPath, { readonly: true });
const objects = db
  .prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, rowid")
  .all();

function q(v) {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "bigint") return v.toString();
  if (v instanceof Uint8Array || Buffer.isBuffer(v)) return "X'" + Buffer.from(v).toString("hex") + "'";
  return "'" + String(v).replace(/'/g, "''") + "'";
}

const out = fs.createWriteStream(outPath, { encoding: "utf8" });
const write = (s) => new Promise((res) => (out.write(s) ? res() : out.once("drain", res)));

(async () => {
  const tables = [];
  for (const o of objects) {
    if (o.type === "table") {
      if (o.name.startsWith("sqlite_") || /^CREATE VIRTUAL/i.test(o.sql)) continue;
      if (onlyTables && !onlyTables.includes(o.name)) continue;
      if (skipTables.includes(o.name)) continue;
      tables.push(o.name);
      await write(o.sql.replace(/;$/, "") + ";\n");
    } else if (o.type === "index" && !onlyTables) {
      if (skipTables.some((t) => o.sql.includes(t))) continue;
      await write(o.sql.replace(/;$/, "") + ";\n");
    }
  }
  const stats = [];
  if (!schemaOnly) {
    for (const t of tables) {
      const rows = db.prepare(`SELECT * FROM "${t.replace(/"/g, '""')}"`).all();
      if (!rows.length) continue;
      const cols = Object.keys(rows[0]);
      const colSql = cols.map((c) => `"${c.replace(/"/g, '""')}"`).join(",");
      const CHUNK = 20;
      for (let i = 0; i < rows.length; i += CHUNK) {
        const slice = rows.slice(i, i + CHUNK);
        const values = slice.map((r) => "(" + cols.map((c) => q(r[c])).join(",") + ")").join(",");
        await write(`INSERT OR IGNORE INTO "${t.replace(/"/g, '""')}" (${colSql}) VALUES ${values};\n`);
      }
      stats.push([t, rows.length]);
    }
  }
  out.end();
  await new Promise((res) => out.on("finish", res));
  console.log(JSON.stringify({ dbPath, outPath, bytes: fs.statSync(outPath).size, tables: stats }));
})();
