// Token phien dang nhap: base64url(payload).base64url(hmac-sha256)
// payload = JSON { email, exp, jti } (exp: ms epoch; jti: id duy nhat cua
// phien, dung de thu hoi khi dang xuat — audit 03/12 M1, dot Vercel 04/12).
// Ky HMAC-SHA256 bang AUTH_SESSION_SECRET. Chi dung WebCrypto co san o ca
// middleware (edge) va route API (node) nen khong can node:crypto o day.
//
// Thu hoi phien (M1): moi phien dang nhap duoc ghi 1 dong vao bang Neon
// `sessions` (model Session trong prisma/schema.prisma — da co san tu truoc,
// chua tung duoc dung) voi tokenHash = SHA-256(token), khong luu token tran.
// verifySession kiem tra dong do qua @neondatabase/serverless (HTTP driver,
// chay duoc o edge runtime — Prisma Client khong chay duoc trong middleware).
// Dang xuat ghi revokedAt; phien khong co trong DB (cu, truoc dot nay) hoac
// da bi thu hoi deu bi tu choi -> dang nhap lai 1 lan sau khi deploy.
import { neon } from "@neondatabase/serverless";
import { TtlCache } from "./securityUtils";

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

// SHA-256 hex cua token — dinh danh phien trong DB, khong luu token tran.
// Dung chung o ca edge (middleware/verifySession) va node (logout).
export async function sessionTokenHash(token: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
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
        jti: crypto.randomUUID(),
      })
    )
  );
  const sig = await hmacHex(secret, payload);
  return `${payload}.${sig}`;
}

// Kiem tra thu hoi (M1): tra true neu phien KHONG hop le de dung nua —
// khong co dong trong DB, da bi thu hoi, hoac khong kiem tra duoc DB.
// Fail closed: loi DB cung tu choi phien (app von phu thuoc Neon cho moi
// du lieu; dang nhap lai duoc ngay khi Neon hoi phuc).
// Positive revocation checks are cached for 5s per token hash so every
// request does not pay a Neon round-trip in middleware. Revocation can
// lag at most 5s on other instances; logout invalidates locally at once
// (invalidateSessionCache). Negative results are never cached.
const revocationCache = new TtlCache<boolean>(5000, 1000);
let cachedNeonUrl = "";
let cachedNeonSql: ReturnType<typeof neon> | null = null;

export async function invalidateSessionCache(token: string): Promise<void> {
  revocationCache.delete(await sessionTokenHash(token));
}

async function isSessionRevoked(token: string): Promise<boolean> {
  const url = process.env.DATABASE_URL;
  if (!url || !url.trim()) return true;
  try {
    if (!cachedNeonSql || cachedNeonUrl !== url.trim()) {
      cachedNeonUrl = url.trim();
      cachedNeonSql = neon(cachedNeonUrl);
    }
    const sql = cachedNeonSql;
    const hash = await sessionTokenHash(token);
    if (revocationCache.get(hash) === false) return false;
    // Chu y: cot Prisma giu ten camelCase (tokenHash/revokedAt) nen phai
    // dung dau ngoac kep — viet revoked_at/token_hash se loi cot khong ton tai.
    const rows = (await sql`SELECT "revokedAt" FROM sessions WHERE "tokenHash" = ${hash} LIMIT 1`) as Array<{ revokedAt?: unknown }>;
    if (!rows || rows.length === 0) return true;
    const revoked = rows[0].revokedAt != null;
    if (!revoked) revocationCache.set(hash, false);
    return revoked;
  } catch (e) {
    console.error("Lỗi kiểm tra thu hồi phiên:", e);
    return true;
  }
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
    // Phien cu (truoc dot Vercel 04/12) khong co jti -> tu choi, dang nhap lai.
    if (!data.jti || typeof data.jti !== "string") return null;
    if (!isAllowedEmail(data.email)) return null;
    if (await isSessionRevoked(token)) return null;
    return { email: data.email };
  } catch {
    return null;
  }
}
