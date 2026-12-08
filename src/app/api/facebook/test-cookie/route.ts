import { NextResponse } from "next/server";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { getPrisma } from "@/lib/prisma";

// Verify a Facebook cookie WITHOUT storing it. The cookie is a full
// session credential; persisting it in plaintext (the old
// facebook_webhook_config.json) was the audit finding. Only verification
// metadata + a SHA-256 fingerprint go to AppConfig. Nothing in the app
// reads a stored cookie anymore (resolve-profile uses the Extension).
const LEGACY_CONFIG_PATH = path.join(process.cwd(), "facebook_webhook_config.json");

function legacyFilePresent(): boolean {
  try {
    return fs.existsSync(LEGACY_CONFIG_PATH);
  } catch {
    return false;
  }
}

function normalizeCookie(raw: string): string {
  let clean = raw.trim();
  if (clean.startsWith("[") && clean.endsWith("]")) {
    try {
      const parsed = JSON.parse(clean);
      if (Array.isArray(parsed)) {
        clean = parsed
          .filter((c) => c && typeof c.name === "string" && typeof c.value === "string")
          .map((c) => `${c.name}=${c.value}`)
          .join("; ");
      }
    } catch {
      // fall through with raw value; format check below rejects it
    }
  }
  return clean.replace(/[\r\n]+/g, "; ");
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const cookie = body?.cookie;
    if (typeof cookie !== "string" || !cookie.trim() || cookie.length > 20000) {
      return NextResponse.json(
        { ok: false, error: "Vui lòng nhập chuỗi cookie Facebook hợp lệ." },
        { status: 400 }
      );
    }
    const cleanCookie = normalizeCookie(cookie);
    const cUser = /c_user=(\d+)/.exec(cleanCookie)?.[1];
    const hasXs = /xs=([^;]+)/.test(cleanCookie);
    if (!cUser || !hasXs) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Cookie thiếu trường c_user hoặc xs. Vui lòng copy dòng 'Cookie:' trong tab Network (F12 -> Network -> F5 -> bấm request đầu tiên -> Request Headers -> Cookie).",
        },
        { status: 400 }
      );
    }

    // Verify against Facebook; any failure is reported as failure.
    let adminName: string | null = null;
    try {
      const fbRes = await fetch("https://m.facebook.com/me", {
        headers: {
          Cookie: cleanCookie,
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
      });
      const location = fbRes.headers.get("location") || "";
      if (fbRes.status >= 300 && fbRes.status < 400 && /login|checkpoint/.test(location)) {
        return NextResponse.json(
          { ok: false, error: "Cookie đã hết hạn hoặc bị Facebook yêu cầu đăng nhập lại." },
          { status: 401 }
        );
      }
      if (!fbRes.ok) {
        return NextResponse.json(
          { ok: false, error: `Facebook trả về ${fbRes.status}, chưa xác minh được cookie.` },
          { status: 502 }
        );
      }
      const html = await fbRes.text();
      const title = /<title>([^<]+)<\/title>/i.exec(html)?.[1]?.trim() || "";
      if (!title || /log in|đăng nhập/i.test(title)) {
        return NextResponse.json(
          { ok: false, error: "Cookie không còn đăng nhập được vào Facebook." },
          { status: 401 }
        );
      }
      adminName = title.replace(/\s*\|\s*Facebook/i, "").trim() || null;
    } catch {
      return NextResponse.json(
        { ok: false, error: "Không gọi được Facebook để xác minh cookie, thử lại sau." },
        { status: 502 }
      );
    }

    const verifiedAt = new Date().toISOString();
    const fingerprint = crypto.createHash("sha256").update(cleanCookie).digest("hex");
    let metadataSaved = false;
    try {
      const prisma = getPrisma();
      const entries: Array<[string, string]> = [
        ["fb_cookie_verified_uid", cUser],
        ["fb_cookie_verified_name", adminName || ""],
        ["fb_cookie_verified_at", verifiedAt],
        ["fb_cookie_fingerprint", fingerprint],
      ];
      await prisma.$transaction(
        entries.map(([key, value]) =>
          prisma.appConfig.upsert({ where: { key }, create: { key, value }, update: { value } })
        )
      );
      metadataSaved = true;
    } catch {
      metadataSaved = false;
    }

    return NextResponse.json({
      ok: true,
      stored: false,
      metadataSaved,
      adminUid: cUser,
      adminName,
      verifiedAt,
      legacyFilePresent: legacyFilePresent(),
      message:
        "Cookie còn sống. Vì bảo mật, app không lưu cookie nữa — chỉ ghi lại lần xác minh này.",
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Lỗi kiểm tra Cookie Facebook" },
      { status: 500 }
    );
  }
}

export async function GET() {
  let values: Record<string, string> = {};
  try {
    const rows = await getPrisma().appConfig.findMany({
      where: {
        key: { in: ["fb_cookie_verified_uid", "fb_cookie_verified_name", "fb_cookie_verified_at"] },
      },
      select: { key: true, value: true },
    });
    for (const r of rows) values[r.key] = r.value;
  } catch {
    values = {};
  }
  return NextResponse.json({
    ok: true,
    // Truthful: no cookie is stored anymore.
    hasCookie: false,
    stored: false,
    hasVerifiedCookie: Boolean(values.fb_cookie_verified_at),
    adminUid: values.fb_cookie_verified_uid || null,
    adminName: values.fb_cookie_verified_name || null,
    updatedAt: values.fb_cookie_verified_at || null,
    legacyFilePresent: legacyFilePresent(),
  });
}
