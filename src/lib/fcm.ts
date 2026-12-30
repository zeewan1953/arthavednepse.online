/**
 * Firebase Cloud Messaging (FCM) server-side helper.
 *
 * Uses the legacy FCM HTTP API (simple server key) so it works on
 * Cloudflare Workers without the heavy firebase-admin SDK.
 *
 * Required env: FCM_SERVER_KEY (Firebase Console -> Project Settings -> Cloud Messaging -> Server key)
 */

export type FcmPayload = {
  title: string;
  body: string;
  data?: Record<string, string>;
};

export async function sendFcmToAll(tokens: string[], payload: FcmPayload): Promise<{ sent: number; failed: number }> {
  const key = process.env.FCM_SERVER_KEY;
  if (!key || tokens.length === 0) return { sent: 0, failed: tokens.length };
  let sent = 0;
  let failed = 0;
  // FCM legacy API accepts up to 1000 registration_ids per request.
  const chunkSize = 500;
  for (let i = 0; i < tokens.length; i += chunkSize) {
    const chunk = tokens.slice(i, i + chunkSize);
    try {
      const res = await fetch("https://fcm.googleapis.com/fcm/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `key=${key}`,
        },
        body: JSON.stringify({
          registration_ids: chunk,
          notification: { title: payload.title, body: payload.body, sound: "default" },
          data: payload.data ?? {},
          priority: "high",
        }),
      });
      if (res.ok) {
        const j = (await res.json()) as any;
        sent += (j?.success ?? chunk.length) as number;
        failed += (j?.failure ?? 0) as number;
      } else {
        failed += chunk.length;
      }
    } catch {
      failed += chunk.length;
    }
  }
  return { sent, failed };
}

export async function getAllFcmTokens(): Promise<string[]> {
  const { execute } = await import("@/lib/db");
  const r = await execute("SELECT token FROM fcm_tokens");
  return r.rows.map((row: any) => String(row.token));
}

export function isFcmConfigured(): boolean {
  return !!process.env.FCM_SERVER_KEY;
}