/**
 * Facebook webhook URL helpers — pure functions, safe to import from both
 * server code and client components (no fs/path imports here).
 *
 * Root cause of the doubled Callback URL (27/11): Settings and the config API
 * both appended "/api/webhooks/facebook" to whatever was stored in
 * `publicDomain`, assuming it was a bare origin. If the stored value already
 * contained a path (e.g. ".../api/v1/facebook/webhook"), the shown URL came
 * out doubled and must not be pasted into Meta.
 *
 * The current OmniCRM receiver is the dedicated
 * giavikinhmon-fb-webhook Worker at /webhook. The older
 * giavikinhmon-backend /api/v1/facebook/webhook value is stale for this
 * app and must not be shown as the Meta callback.
 */

/** Keep only scheme + host (+ port) of a domain/URL; drop any path/query. */
export function normalizePublicDomain(value: string): string {
  const v = (value || "").trim().replace(/\/+$/, "");
  if (!v) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return u.origin;
  } catch {
    return v;
  }
}

/** True neu gia tri da la mot Callback URL day du — giu nguyen, dung cat path. */
export function isCompleteWebhookUrl(value: string): boolean {
  const raw = (value || "").trim().replace(/\/+$/, "");
  return (
    raw.endsWith("/api/webhooks/facebook") ||
    raw.endsWith("/api/v1/facebook/webhook")
  );
}

/** Build the Callback URL Meta must call. */
export function buildFacebookWebhookUrl(publicDomain: string, fallbackOrigin = ""): string {
  const raw = (publicDomain || "").trim().replace(/\/+$/, "");
  // Already a complete callback URL — use as-is, never append again.
  // Ca 2 dang: /api/webhooks/facebook (app tren may anh) va
  // /api/v1/facebook/webhook (Worker giavikinhmon-backend).
  if (isCompleteWebhookUrl(raw)) return raw;
  const origin = normalizePublicDomain(raw) || fallbackOrigin.trim().replace(/\/+$/, "");
  return origin ? `${origin}/api/webhooks/facebook` : "/api/webhooks/facebook";
}


export const CANONICAL_FB_WEBHOOK_WORKER_URL =
  "https://giavikinhmon-fb-webhook.tinhnc1.workers.dev";

/** Callback Meta must use for the current Worker -> app path. */
export function canonicalFacebookWebhookUrl(workerUrl = ""): string {
  const raw = (workerUrl || "").trim().replace(/\/+$/, "");
  const origin = normalizePublicDomain(raw);
  // Never revive the old backend Worker or an arbitrary stored URL as
  // the Meta callback for OmniCRM.
  if (origin !== CANONICAL_FB_WEBHOOK_WORKER_URL) {
    return `${CANONICAL_FB_WEBHOOK_WORKER_URL}/webhook`;
  }
  return `${origin}/webhook`;
}

/** Old backend callback values are display/config leftovers, not app origin. */
export function isStaleBackendWebhookUrl(value: string): boolean {
  return /giavikinhmon-backend\.tinhnc1\.workers\.dev\/api\/v1\/facebook\/webhook\/?$/i.test(
    (value || "").trim()
  );
}
