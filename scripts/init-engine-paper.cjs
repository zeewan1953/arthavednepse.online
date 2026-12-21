const fs=require("node:fs"),path=require("node:path");
const {createClient}=require("@libsql/client");
if(fs.existsSync(".env.local"))process.loadEnvFile(".env.local");
if(!process.argv.includes("--remote"))throw new Error("Use --remote with a verified database backup.");
const backup=process.argv[process.argv.indexOf("--backup")+1];
if(!process.argv.includes("--backup")||!backup||!fs.existsSync(backup)||fs.statSync(backup).size<100)
  throw new Error("A verified backup file is required.");
const url=process.env.ENGINE_PAPER_DATABASE_URL||process.env.TURSO_DATABASE_URL;
const token=process.env.ENGINE_PAPER_AUTH_TOKEN||process.env.TURSO_AUTH_TOKEN;
if(!url||!token)throw new Error("Remote paper storage is not configured.");
const c=createClient({url,authToken:token});
c.executeMultiple(fs.readFileSync(path.join("db","engine-paper.sql"),"utf8"))
 .then(()=>console.log("Engine paper tables are ready.")).finally(()=>c.close());
