// Token phien dang nhap: base64url(payload).base64url(hmac-sha256)
// payload = JSON { email, exp } (exp: ms epoch). Ky HMAC-SHA256 bang
// AUTH_SESSION_SECRET. Chi dung WebCrypto co san o ca middleware (edge)
// va route API (node) nen khong can node:crypto o day.
export const SESSION_COOKIE = "omnicrm_session";
export const SESSION_DAYS = 7;

function b64urlEncode(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(str: string): Uint8Array {
  const s = str.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function hmacHex(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return b64urlEncode(new Uint8Array(sig));
}

export function getSessionSecret(): string | null {
  const s = process.env.AUTH_SESSION_SECRET;
  return s && s.trim() ? s.trim() : null;
}

// Danh sach email duoc phep dang nhap, doc tu bien moi truong
// AUTH_ALLOWED_EMAILS (nhieu email cach nhau bang dau phay).
// Khong co danh sach thi khong ai dang nhap duoc (fail closed).
export function getAllowedEmails(): string[] {
  const raw = process.env.AUTH_ALLOWED_EMAILS || "";
  return raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isAllowedEmail(email: string): boolean {
  const list = getAllowedEmails();
  return list.length > 0 && list.includes(email.trim().toLowerCase());
}

export async function signSession(email: string, days = SESSION_DAYS): Promise<string | null> {
  const secret = getSessionSecret();
  if (!secret) return null;
  const payload = b64urlEncode(
    new TextEncoder().encode(
      JSON.stringify({
        email: email.trim().toLowerCase(),
        exp: Date.now() + days * 24 * 3600 * 1000,
      })
    )
  );
  const sig = await hmacHex(secret, payload);
  return `${payload}.${sig}`;
}

export async function verifySession(
  token: string | null | undefined
): Promise<{ email: string } | null> {
  if (!token) return null;
  const secret = getSessionSecret();
  if (!secret) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expect = await hmacHex(secret, payload);
  if (!timingSafeEqual(sig, expect)) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(b64urlDecode(payload)));
    if (!data.email || typeof data.exp !== "number" || data.exp <= Date.now()) return null;
    if (!isAllowedEmail(data.email)) return null;
    return { email: data.email };
  } catch {
    return null;
  }
}
