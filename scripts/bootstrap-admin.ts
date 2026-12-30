import { db } from "../src/lib/db";
import { hashPassword } from "../src/lib/auth-server";
import crypto from "node:crypto";

async function main() {
  const email = process.env.ADMIN_EMAIL || "admin@arthavednepse.com";
  const password = process.env.ADMIN_PASSWORD || "ChangeMe123!";
  
  const id = crypto.randomUUID();
  const hash = hashPassword(password);
  
  await db.execute({
    sql: "INSERT OR REPLACE INTO admin_users (id, email, passwordHash, role, createdAt) VALUES (?, ?, ?, ?, ?)",
    args: [id, email, hash, "owner", Date.now()],
  });
  
  console.log(`Admin user created: ${email}`);
  console.log("Password:", password);
  console.log("CHANGE THIS PASSWORD IMMEDIATELY!");
}

main().catch(console.error);