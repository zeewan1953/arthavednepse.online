import { NextResponse } from "next/server";
import { displayEmail, ensureUserProfile, findUserByEmail, getSessionUser, isEmail } from "@/lib/auth-server";
import { db } from "@/lib/db";
import { ensureChatSchema, ensureAnId } from "@/lib/chat-room-db";

/**
 * GET /api/profile
 * The profile is the signed-in user row itself (same id key), so every login
 * path opens the same profile. Missing profile fields are filled in here.
 */
export async function GET() {
  const found = await getSessionUser();
  if (!found) return NextResponse.json({ ok: false }, { status: 401 });
  const user = await ensureUserProfile(found);
  // Ensure AN ID exists and is unified with uniqueId.
  try {
    await ensureChatSchema();
    const anId = await ensureAnId(user.id);
    (user as any).anId = anId;
    user.uniqueId = anId;
  } catch {}
  let bio: string | null = null;
  try {
    await ensureChatSchema();
    const prof = await db.execute({ sql: "SELECT bio FROM chat_profiles WHERE userId = ?", args: [user.id] });
    bio = prof.rows[0]?.bio ? String(prof.rows[0].bio) : null;
  } catch {}
  return NextResponse.json({ ok: true, user: {
    id: user.id,
    name: user.name,
    email: displayEmail(user.email) ?? user.email,
    mobile: user.mobile,
    uniqueId: (user as any).anId ?? user.uniqueId ?? null,
    anId: (user as any).anId ?? user.uniqueId ?? null,
    profilePicture: user.profilePicture ?? null,
    bio,
    createdAt: user.createdAt ?? null,
  }});
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });
  await ensureUserProfile(user);
  const body = await req.json().catch(() => ({}));
  const name = body.name != null ? String(body.name).trim() : undefined;
  const email = body.email != null ? String(body.email).trim().toLowerCase() : undefined;
  const mobile = body.mobile != null ? String(body.mobile).trim() : undefined;
  const profilePicture = body.profilePicture !== undefined ? body.profilePicture : undefined;
  const bio = body.bio !== undefined ? String(body.bio) : undefined;
  if (email !== undefined) {
    if (!isEmail(email)) return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });
    const other = await findUserByEmail(email);
    if (other && other.id !== user.id) {
      return NextResponse.json({ ok: false, error: "This email is already in use." }, { status: 409 });
    }
  }
  const sets: string[] = [];
  const args: any[] = [];
  if (name !== undefined) { sets.push("name=?"); args.push(name); }
  if (email !== undefined) { sets.push("email=?"); args.push(email); }
  if (mobile !== undefined) { sets.push("mobile=?"); args.push(mobile); }
  if (profilePicture !== undefined) { sets.push("profilePicture=?"); args.push(profilePicture); }
  if (sets.length) {
    args.push(user.id);
    await db.execute({ sql: `UPDATE users SET ${sets.join(",")} WHERE id=?`, args });
  }
  if (bio !== undefined) {
    try {
      await ensureChatSchema();
      await db.execute({ sql: `INSERT INTO chat_profiles (userId, displayName, bio, status, lastSeen) VALUES (?,?,?, 'online', ?) ON CONFLICT(userId) DO UPDATE SET bio=excluded.bio`, args: [user.id, user.name ?? null, bio, Date.now()] });
    } catch {}
  }
  return NextResponse.json({ ok: true });
}
