const {createClient}=require("@libsql/client");
process.loadEnvFile(".env.local");
const c=createClient({url:process.env.TURSO_DATABASE_URL,authToken:process.env.TURSO_AUTH_TOKEN});
(async()=>{
 const r=await c.execute("SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
 console.log("Tables:",r.rows.length);
 for(const row of r.rows){const name=String(row.name);const q='"'+name.replaceAll('"','""')+'"';const n=await c.execute("SELECT COUNT(*) AS n FROM "+q);console.log(name, String(n.rows[0].n));}
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>c.close());
