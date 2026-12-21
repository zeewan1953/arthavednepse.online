const {createClient}=require("@libsql/client");
const fs=require("node:fs"),zlib=require("node:zlib"),{once}=require("node:events");
process.loadEnvFile(".env.local");
const c=createClient({url:process.env.TURSO_DATABASE_URL,authToken:process.env.TURSO_AUTH_TOKEN});
const target="C:/Users/Think/Documents/Codex/2026-12-20/d-nepserun/work/arthaved-app-before-engine-paper.sql.gz";
const out=fs.createWriteStream(target,{flags:"wx"}),gz=zlib.createGzip({level:1});gz.pipe(out);
const write=async s=>{if(!gz.write(s))await once(gz,"drain");};
const ident=s=>'"'+String(s).replaceAll('"','""')+'"';
const literal=x=>x==null?"NULL":typeof x==="number"?(Number.isFinite(x)?String(x):"NULL"):
  typeof x==="bigint"?String(x):typeof x==="string"?(x.includes("\0")?"CAST(X'"+Buffer.from(x).toString("hex")+"' AS TEXT)":"'"+x.replaceAll("'","''")+"'"):
  "X'"+Buffer.from(x).toString("hex")+"'";
(async()=>{
 const tx=await c.transaction("read");
 try {
  const schema=(await tx.execute("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY type,name")).rows;
  await write("PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\n");
  const tables=schema.filter(r=>r.type==="table");
  for(const t of tables)await write(String(t.sql)+";\n");
  let total=0;
  for(const t of tables){
   const name=String(t.name);let offset=0;
   for(;;){
    const r=await tx.execute("SELECT * FROM "+ident(name)+" LIMIT 5000 OFFSET "+offset);
    if(!r.rows.length)break;
    const cols=r.columns.map(ident).join(",");
    let chunk="";
    for(const row of r.rows){chunk+="INSERT INTO "+ident(name)+"("+cols+") VALUES("+r.columns.map(k=>literal(row[k])).join(",")+");\n";}
    await write(chunk);offset+=r.rows.length;total+=r.rows.length;
    if(r.rows.length<5000)break;
   }
   console.log(name,offset);
  }
  for(const t of schema.filter(r=>r.type!=="table"))await write(String(t.sql)+";\n");
  await write("COMMIT;\n");await tx.commit();gz.end();await once(out,"finish");
  console.log("Backup complete",total,fs.statSync(target).size);
 }catch(e){await tx.rollback().catch(()=>{});gz.destroy();out.destroy();throw e;}
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>c.close());
