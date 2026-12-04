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
 * BAI HOC 29/11: khong phai moi publicDomain deu la origin cua app tren may
 * anh. Gia tri dang luu hien tai la URL day du cua Worker
 * giavikinhmon-backend (".../api/v1/facebook/webhook") — Worker nay co
 * endpoint webhook RIENG, da kiem chung song (tra 403 khi sai token).
 * Neu cat path di roi ghep "/api/webhooks/facebook" thi URL do ra 404 tren
 * Worker, Meta khong xac thuc duoc. Vi vay: URL nao da chua duong dan
 * webhook thi GIU NGUYEN, khong ghep them.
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
