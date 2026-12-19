import { createClient } from "@libsql/client";
import fs from "node:fs";
const envText = fs.readFileSync(".env.local","utf8");
for (const line of envText.split(/\n/)){const m=line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2].trim();}
const db=createClient({url:process.env.TURSO_DATABASE_URL,authToken:process.env.TURSO_AUTH_TOKEN});
await db.execute({sql:"DELETE FROM otps WHERE email LIKE ?",args:["finaltest_%@gmail.com"]});
await db.execute("DELETE FROM sessions WHERE user_id NOT IN (SELECT id FROM users)");
const c=await db.execute("SELECT COUNT(*) as c FROM users");
console.log("remaining users:", c.rows[0].c);
console.log("done");