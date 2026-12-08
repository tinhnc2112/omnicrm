// Dang nhap bang ma 6 so gui ve Gmail qua Resend.
// Ma chi luu dang hash trong bang Neon `otp_codes` (model OtpCode — khong
// luu ma tran), dung 1 lan, het han 10 phut, toi da 5 lan gui/gio cho 1
// email (dem trong `otp_send_logs`, model OtpSendLog), nhap sai 5 lan thi
// khoa 15 phut.
//
// KHONG dung file data/auth.json nua: filesystem tren Vercel chi doc
// (/var/task read-only) va phu du theo invocation nen writeStore cu chi
// console.error roi van tra 200 — nguoi dung tuong ma da gui nhung hash
// khong bao gio duoc luu, verify luon 400 "Chưa có mã...". Luu Neon thi
// chay duoc ca local lan Vercel (app von dung Neon cho moi du lieu khac).
//
// Quy tac fail-closed: bat cu buoc DB nao that bai (doc/ghi ma, dem luot
// gui) thi tra loi 503, KHONG bao "da gui ma" khi ma chua luu duoc.
import crypto from "crypto";
import { getSessionSecret, isAllowedEmail } from "./authToken";
import { getPrisma } from "./prisma";

export const CODE_TTL_MS = 10 * 60 * 1000;
export const CODE_MAX_SENDS_PER_HOUR = 5;
export const CODE_MAX_ATTEMPTS = 5;
export const CODE_LOCK_MS = 15 * 60 * 1000;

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

// Don dep best-effort, khong chan request: xoa ma da het han.
function pruneExpiredCodes(email: string) {
  try {
    getPrisma()
      .otpCode.deleteMany({ where: { email, expiresAt: { lt: new Date() } } })
      .catch(() => {});
  } catch {
    // Bo qua — don dep that bai khong anh huong dang nhap.
  }
}

export async function requestLoginCode(rawEmail: string): Promise<SendCodeResult> {
  const email = normalizeEmail(rawEmail);
  if (!validEmail(email)) {
    return { ok: false, status: 400, error: "Email chưa đúng định dạng." };
  }
  if (!isAllowedEmail(email)) {
    // Trả kết quả chung như email hợp lệ để không lộ danh sách admin.
    return { ok: true };
  }
  let prisma: ReturnType<typeof getPrisma>;
  try {
    prisma = getPrisma();
  } catch (e) {
    console.error("Lỗi khởi tạo Prisma (OTP):", e);
    return { ok: false, status: 503, error: "Dịch vụ đăng nhập chưa sẵn sàng. Vui lòng thử lại sau." };
  }
  const now = new Date();
  const oneHourAgo = new Date(now.getTime() - 3600 * 1000);
  pruneExpiredCodes(email);
  let sends: number;
  try {
    sends = await prisma.otpSendLog.count({
      where: { email, sentAt: { gt: oneHourAgo } },
    });
  } catch (e) {
    console.error("Lỗi đọc otp_send_logs:", e);
    return { ok: false, status: 503, error: "Không kiểm tra được giới hạn gửi mã. Vui lòng thử lại sau." };
  }
  if (sends >= CODE_MAX_SENDS_PER_HOUR) {
    return { ok: false, status: 429, error: "Đã yêu cầu gửi mã quá nhiều lần. Vui lòng thử lại sau 1 giờ." };
  }
  let existing: { lockedUntil: Date | null } | null;
  try {
    existing = await prisma.otpCode.findFirst({
      where: { email },
      orderBy: { createdAt: "desc" },
      select: { lockedUntil: true },
    });
  } catch (e) {
    console.error("Lỗi đọc otp_codes:", e);
    return { ok: false, status: 503, error: "Không kiểm tra được trạng thái mã. Vui lòng thử lại sau." };
  }
  if (existing && existing.lockedUntil && existing.lockedUntil.getTime() > now.getTime()) {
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
  // Luu ma TRUOC khi gui mail: neu khong luu duoc thi bao loi that (503),
  // khong duoc tra "da gui" trong khi ma chua he duoc luu (loi cu tren Vercel).
  let createdId: string;
  try {
    const created = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${email}))`;
      const recentSends = await tx.otpSendLog.count({
        where: { email, sentAt: { gt: oneHourAgo } },
      });
      if (recentSends >= CODE_MAX_SENDS_PER_HOUR) {
        throw new Error("OTP_SEND_LIMIT");
      }
      await tx.otpSendLog.create({ data: { email, sentAt: now } });
      await tx.otpCode.deleteMany({ where: { email } });
      return tx.otpCode.create({
        data: {
          email,
          codeHash: hashCode(email, code),
          expiresAt: new Date(now.getTime() + CODE_TTL_MS),
          attempts: 0,
          lockedUntil: null,
        },
      });
    });
    createdId = created.id;
  } catch (e) {
    if (e instanceof Error && e.message === "OTP_SEND_LIMIT") {
      return { ok: false, status: 429, error: "Đã yêu cầu gửi mã quá nhiều lần. Vui lòng thử lại sau 1 giờ." };
    }
    console.error("Lỗi lưu mã OTP vào Neon:", e);
    return { ok: false, status: 503, error: "Không lưu được mã đăng nhập. Vui lòng thử lại sau." };
  }
  const sent = await sendCodeEmail(email, code, apiKey.trim());
  if (!sent) {
    // Thu hoi ma vua tao: khong de lai ma "mo coi" ma nguoi dung khong nhan duoc.
    await prisma.otpCode.delete({ where: { id: createdId } }).catch(() => {});
    return { ok: false, status: 502, error: "Không gửi được email. Vui lòng thử lại sau." };
  }
  return { ok: true };
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; status: number; error: string; remaining?: number };

export async function verifyLoginCode(rawEmail: string, rawCode: string): Promise<VerifyResult> {
  const email = normalizeEmail(rawEmail);
  const code = (rawCode || "").trim();
  if (!validEmail(email) || !/^\d{6}$/.test(code)) {
    return { ok: false, status: 400, error: "Nhập đủ 6 số của mã." };
  }
  if (!isAllowedEmail(email)) {
    return { ok: false, status: 400, error: "Mã chưa đúng hoặc đã hết hạn. Vui lòng yêu cầu gửi mã mới." };
  }
  let prisma: ReturnType<typeof getPrisma>;
  try {
    prisma = getPrisma();
  } catch (e) {
    console.error("Lỗi khởi tạo Prisma (OTP):", e);
    return { ok: false, status: 503, error: "Dịch vụ đăng nhập chưa sẵn sàng. Vui lòng thử lại sau." };
  }
  let entry;
  try {
    entry = await prisma.otpCode.findFirst({
      where: { email },
      orderBy: { createdAt: "desc" },
    });
  } catch (e) {
    console.error("Lỗi đọc otp_codes:", e);
    return { ok: false, status: 503, error: "Không kiểm tra được mã. Vui lòng thử lại sau." };
  }
  const now = new Date();
  if (!entry || entry.usedAt) {
    return { ok: false, status: 400, error: "Chưa có mã cho email này, hoặc mã đã hết hạn. Vui lòng yêu cầu gửi mã mới." };
  }
  if (entry.lockedUntil && entry.lockedUntil.getTime() > now.getTime()) {
    return {
      ok: false,
      status: 429,
      error: "Tài khoản đang tạm khóa vì nhập sai quá nhiều lần. Thử lại sau 15 phút.",
    };
  }
  if (entry.expiresAt.getTime() <= now.getTime()) {
    await prisma.otpCode.delete({ where: { id: entry.id } }).catch(() => {});
    return { ok: false, status: 400, error: "Mã đã hết hạn. Vui lòng yêu cầu gửi mã mới." };
  }
  if (!timingSafeEqualHex(entry.codeHash, hashCode(email, code))) {
    const updated = await prisma.otpCode.updateMany({
      where: { id: entry.id, usedAt: null, attempts: { lt: CODE_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    }).catch(() => ({ count: 0 }));
    if (updated.count === 0) {
      return { ok: false, status: 429, error: "Nhập sai mã quá 5 lần. Tài khoản tạm khóa trong 15 phút." };
    }
    const current = await prisma.otpCode.findUnique({
      where: { id: entry.id },
      select: { attempts: true },
    }).catch(() => null);
    const attempts = current?.attempts ?? entry.attempts + 1;
    if (attempts >= CODE_MAX_ATTEMPTS) {
      await prisma.otpCode.updateMany({
        where: { id: entry.id, usedAt: null },
        data: { lockedUntil: new Date(now.getTime() + CODE_LOCK_MS) },
      }).catch(() => {});
      return { ok: false, status: 429, error: "Nhập sai mã quá 5 lần. Tài khoản tạm khóa trong 15 phút." };
    }
    return {
      ok: false,
      status: 400,
      error: `Mã chưa đúng. Còn ${CODE_MAX_ATTEMPTS - attempts} lần thử.`,
      remaining: CODE_MAX_ATTEMPTS - attempts,
    };
  }
  // Dung 1 lan nguyen tu: chi mot request song song thang duoc.
  const used = await prisma.otpCode.updateMany({
    where: { id: entry.id, usedAt: null, attempts: { lt: CODE_MAX_ATTEMPTS } },
    data: { usedAt: now },
  }).catch((e) => {
    console.error("Lỗi đánh dấu mã OTP đã dùng:", e);
    return { count: 0 };
  });
  if (used.count === 0) {
    return { ok: false, status: 400, error: "Mã đã được sử dụng hoặc đã hết hạn. Vui lòng yêu cầu gửi mã mới." };
  }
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
        subject: "Mã đăng nhập OmniCRM",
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
