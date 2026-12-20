import { createClient } from "@libsql/client";
import path from "node:path";
const db = createClient({ url: "file:" + path.join(process.cwd(), "data", "darisir.db").replace(/\\/g, "/") });
const now = new Date().toISOString();
const engines = [
  ["mercury", "Mercury", "SHADOW_ONLY", "1", null],
  ["venus", "Venus", "SHADOW_ONLY", "1", null],
  ["consensus", "Consensus", "SHADOW_ONLY", "1", null],
  ["mtf_daily", "AXION MTF Daily", "BLOCKED", "1", null],
];
for (const [id,name,status,ver,ph] of engines) {
  await db.execute({ sql: "INSERT OR REPLACE INTO engine_registry (id,name,status,version,params_hash,created_at,updated_at) VALUES (?,?,?,?,?,?,?)", args: [id,name,status,ver,ph,now,now] });
}
// change_log entry
await db.execute({ sql: "INSERT INTO change_log (type,entity,message,payload,created_at) VALUES (?,?,?,?,?)", args: ["ENGINE_STATUS","registry","Seeded engine registry with initial statuses",JSON.stringify(engines),now] });
await db.close();
console.log("seeded");
