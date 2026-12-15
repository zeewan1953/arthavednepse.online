/**
 * Failure notifications (step 4).
 *
 * Two outputs:
 *  - a line in data/agent/notifications.log (always);
 *  - an optional JSON POST to AGENT_NOTIFY_WEBHOOK.
 *
 * Notification failure never breaks a collection run. The result says what
 * happened so the caller can report it.
 */

import fs from "node:fs/promises";
import path from "node:path";

export type NotifyConfig = {
  webhookUrl?: string;
  minFailures: number;
  logFile?: string;
  timeoutMs?: number;
};

export type NotifyPayload = {
  kind: "agent-tick";
  ok: boolean;
  failed: string[];
  stale: string[];
  summary: string;
  at: string;
};

export type NotifyResult = { sent: boolean; skipped?: string; error?: string; logged: boolean };

export type NotifySender = (url: string, payload: NotifyPayload, timeoutMs: number) => Promise<void>;

const defaultSender: NotifySender = async (url, payload, timeoutMs) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`webhook HTTP ${res.status}`);
  } finally {
    clearTimeout(timer);
  }
};

function logPath(config: NotifyConfig): string {
  if (config.logFile) return config.logFile;
  const dir = process.env.VERCEL === "1" ? "/tmp/agent" : path.join(process.cwd(), "data", "agent");
  return path.join(dir, "notifications.log");
}

export async function notifyFailure(
  payload: NotifyPayload,
  config: NotifyConfig,
  sender: NotifySender = defaultSender,
): Promise<NotifyResult> {
  let logged = false;
  try {
    const file = logPath(config);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.appendFile(file, `${payload.at} ${payload.ok ? "OK" : "ALERT"} ${payload.summary}\n`, "utf-8");
    logged = true;
  } catch {
    logged = false;
  }

  if (!config.webhookUrl) return { sent: false, skipped: "no webhook configured", logged };

  try {
    await sender(config.webhookUrl, payload, config.timeoutMs ?? 10_000);
    return { sent: true, logged };
  } catch (e) {
    return { sent: false, error: (e as Error)?.message ?? "webhook failed", logged };
  }
}

export function shouldNotify(summary: { failed: string[]; stale: string[] }, minFailures: number): boolean {
  return summary.failed.length >= Math.max(1, minFailures) || summary.stale.length > 0;
}
