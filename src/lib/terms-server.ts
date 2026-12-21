import "server-only";
import { db } from "@/lib/db";
import { CURRENT_TERMS_VERSION } from "@/lib/terms";

export async function hasAcceptedCurrentTerms(userId: string): Promise<boolean> {
  const r = await db.execute({
    sql: "SELECT accepted FROM user_terms_acceptance WHERE user_id = ? AND terms_version = ? LIMIT 1",
    args: [userId, CURRENT_TERMS_VERSION],
  });
  const row = r.rows[0];
  return !!row && Number(row.accepted) === 1;
}

export async function recordTermsAcceptance(userId: string): Promise<void> {
  const now = Date.now();
  await db.execute({
    sql: `INSERT INTO user_terms_acceptance (user_id, terms_version, accepted, accepted_at, consent_text_version, created_at, updated_at)
          VALUES (?, ?, 1, ?, ?, ?, ?)
          ON CONFLICT(user_id, terms_version) DO UPDATE SET
            accepted = 1,
            accepted_at = excluded.accepted_at,
            consent_text_version = excluded.consent_text_version,
            updated_at = excluded.updated_at`,
    args: [userId, CURRENT_TERMS_VERSION, now, CURRENT_TERMS_VERSION, now, now],
  });
}
