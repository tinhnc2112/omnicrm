// Dang nhap bang ma 6 so gui ve Gmail qua Resend.
// Ma chi luu dang hash trong data/auth.json (khong luu ma tran), dung 1 lan,
// het han 10 phut, toi da 5 lan gui/gio cho 1 email, nhap sai 5 lan thi khoa 15 phut.
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { getSessionSecret, isAllowedEmail } from "./authToken";

const DATA_DIR = path.join(process.cwd(), "data");
const AUTH_FILE = "auth.json";

export const CODE_TTL_MS = 10 * 60 * 1000;
export const CODE_MAX_SENDS_PER_HOUR = 5;
export const CODE_MAX_ATTEMPTS = 5;
export const CODE_LOCK_MS = 15 * 60 * 1000;

type CodeEntry = {
  hash: string;
  expiresAt: number;
  attempts: number;
  lockedUntil: number;
};

type AuthStore = {
  codes: Record<string, CodeEntry>;
  sends: Record<string, number[]>;
};

function readStore(): AuthStore {
  const filePath = path.join(DATA_DIR, AUTH_FILE);
  try {
    if (fs.existsSync(filePath)) {
      const data = JSON.parse(fs.readFileSync(filePath, "utf-8")) as AuthStore;
      const now = Date.now();
      const codes = data.codes || {};
      for (const [email, c] of Object.entries(codes)) {
        if (c.expiresAt <= now && c.lockedUntil <= now) delete codes[email];
      }
      return { codes, sends: data.sends || {} };
    }
  } catch (e) {
    console.error("Lỗi đọc file auth.json:", e);
  }
  return { codes: {}, sends: {} };
}

function writeStore(store: AuthStore) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(path.join(DATA_DIR, AUTH_FILE), JSON.stringify(store, null, 2), "utf-8");
  } catch (e) {
    console.error("Lỗi ghi file auth.json:", e);
  }
}

function hashCode(email: string, code: string): string {
  const secret = getSessionSecret();
  const msg = `${email}:${code}`;
  return secret
    ? crypto.createHmac("sha256", secret).update(msg).digest("hex")
    : crypto.createHash("sha256").update(msg).digest("hex");
}

function timingSafeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export function normalizeEmail(email: string): string {
  return (email || "").trim().toLowerCase();
}

export function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export type SendCodeResult = { ok: true } | { ok: false; status: number; error: string };

export async function requestLoginCode(rawEmail: string): Promise<SendCodeResult> {
  const email = normalizeEmail(rawEmail);
  if (!validEmail(email)) {
    return { ok: false, status: 400, error: "Email chưa đúng định dạng." };
  }
  if (!isAllowedEmail(email)) {
    return {
      ok: false,
      status: 403,
      error: "Email này chưa được cấp quyền truy cập. Vui lòng liên hệ quản trị viên hệ thống.",
    };
  }
  const store = readStore();
  const now = Date.now();
  const sends = (store.sends[email] || []).filter((t) => now - t < 3600 * 1000);
  if (sends.length >= CODE_MAX_SENDS_PER_HOUR) {
    return { ok: false, status: 429, error: "Đã yêu cầu gửi mã quá nhiều lần. Vui lòng thử lại sau 1 giờ." };
  }
  const existing = store.codes[email];
  if (existing && existing.lockedUntil > now) {
    return {
      ok: false,
      status: 429,
      error: "Tài khoản đang tạm khóa do nhập sai mã quá nhiều lần. Vui lòng thử lại sau 15 phút.",
    };
  }
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    return {
      ok: false,
      status: 503,
      error: "Dịch vụ gửi email chưa được cấu hình. Vui lòng liên hệ quản trị viên hệ thống.",
    };
  }
  const code = String(crypto.randomInt(100000, 1000000));
  const sent = await sendCodeEmail(email, code, apiKey.trim());
  if (!sent) {
    return { ok: false, status: 502, error: "Không gửi được email. Vui lòng thử lại sau." };
  }
  store.codes[email] = {
    hash: hashCode(email, code),
    expiresAt: now + CODE_TTL_MS,
    attempts: 0,
    lockedUntil: 0,
  };
  store.sends[email] = [...sends, now];
  writeStore(store);
  return { ok: true };
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; status: number; error: string; remaining?: number };

export function verifyLoginCode(rawEmail: string, rawCode: string): VerifyResult {
  const email = normalizeEmail(rawEmail);
  const code = (rawCode || "").trim();
  if (!validEmail(email) || !/^\d{6}$/.test(code)) {
    return { ok: false, status: 400, error: "Nhập đủ 6 số của mã." };
  }
  if (!isAllowedEmail(email)) {
    return { ok: false, status: 403, error: "Email này chưa được cấp quyền truy cập. Vui lòng liên hệ quản trị viên hệ thống." };
  }
  const store = readStore();
  const now = Date.now();
  const entry = store.codes[email];
  if (!entry) {
    return { ok: false, status: 400, error: "Chưa có mã cho email này, hoặc mã đã hết hạn. Vui lòng yêu cầu gửi mã mới." };
  }
  if (entry.lockedUntil > now) {
    return {
      ok: false,
      status: 429,
      error: "Tài khoản đang tạm khóa vì nhập sai quá nhiều lần. Thử lại sau 15 phút.",
    };
  }
  if (entry.expiresAt <= now) {
    delete store.codes[email];
    writeStore(store);
    return { ok: false, status: 400, error: "Mã đã hết hạn. Vui lòng yêu cầu gửi mã mới." };
  }
  if (!timingSafeEqualHex(entry.hash, hashCode(email, code))) {
    entry.attempts += 1;
    if (entry.attempts >= CODE_MAX_ATTEMPTS) {
      entry.lockedUntil = now + CODE_LOCK_MS;
      writeStore(store);
      return { ok: false, status: 429, error: "Nhập sai mã quá 5 lần. Tài khoản tạm khóa trong 15 phút." };
    }
    writeStore(store);
    return {
      ok: false,
      status: 400,
      error: `Mã chưa đúng. Còn ${CODE_MAX_ATTEMPTS - entry.attempts} lần thử.`,
      remaining: CODE_MAX_ATTEMPTS - entry.attempts,
    };
  }
  delete store.codes[email];
  writeStore(store);
  return { ok: true };
}

async function sendCodeEmail(to: string, code: string, apiKey: string): Promise<boolean> {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "OmniCRM <onboarding@resend.dev>",
        to: [to],
        subject: `Mã đăng nhập OmniCRM: ${code}`,
        text: `Mã đăng nhập OmniCRM của bạn là: ${code}\nMã chỉ dùng một lần và hết hạn sau 10 phút. Nếu bạn không yêu cầu mã này, hãy bỏ qua email này.`,
        html: `<div style="font-family:sans-serif;max-width:480px;margin:0 auto"><h2 style="font-size:18px">Mã đăng nhập OmniCRM</h2><p>Mã của bạn là:</p><p style="font-size:32px;letter-spacing:8px;font-weight:700">${code}</p><p style="color:#666">Mã chỉ dùng một lần và hết hạn sau 10 phút. Nếu bạn không yêu cầu mã này, hãy bỏ qua email này.</p></div>`,
      }),
    });
    if (!res.ok) {
      console.error("Resend trả lỗi:", res.status, await res.text().catch(() => ""));
      return false;
    }
    return true;
  } catch (e) {
    console.error("Lỗi gửi mail Resend:", e);
    return false;
  }
}
