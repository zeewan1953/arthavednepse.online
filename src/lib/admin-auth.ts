import "server-only";
import { cookies } from "next/headers";
import { db } from "@/lib/db";

export const ADMIN_SESSION_COOKIE = "an_admin_session";

export type AdminUser = {
  id: string;
  email: string;
  role: string;
};

export async function getAdminSession(): Promise<AdminUser | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
    if (!token) return null;

    const r = await db.execute({
      sql: "SELECT s.adminId, s.expiresAt, a.email, a.role FROM admin_sessions s JOIN admin_users a ON s.adminId = a.id WHERE s.token = ?",
      args: [token],
    });
    const row = r.rows[0] as any;
    if (!row) return null;
    if (row.expiresAt < Date.now()) {
      await db.execute({ sql: "DELETE FROM admin_sessions WHERE token = ?", args: [token] });
      return null;
    }
    return { id: row.adminId, email: row.email, role: row.role };
  } catch {
    return null;
  }
}

export async function requireAdmin(): Promise<AdminUser> {
  const admin = await getAdminSession();
  if (!admin) throw new Error("Unauthorized");
  return admin;
}