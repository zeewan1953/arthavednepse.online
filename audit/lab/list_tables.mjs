import { createClient } from "@libsql/client";
import path from "node:path";
const db = createClient({ url: "file:" + path.join(process.cwd(), "data", "darisir.db").replace(/\\/g, "/") });
const r = await db.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
console.log(r.rows.map(x => String(x.name)).join("\n"));
await db.close();
