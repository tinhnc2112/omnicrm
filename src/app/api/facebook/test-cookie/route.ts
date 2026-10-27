import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";

const CONFIG_PATH = path.join(process.cwd(), "facebook_webhook_config.json");

function getStoredConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
    }
  } catch (e) {
    console.error("Error reading config:", e);
  }
  return {};
}

function saveConfig(cfg: any) {
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), "utf8");
    return true;
  } catch (e) {
    console.error("Error saving config:", e);
    return false;
  }
}

export async function POST(req: Request) {
  try {
    const { cookie } = await req.json();

    if (!cookie || typeof cookie !== "string") {
      return NextResponse.json(
        { ok: false, error: "Vui lòng nhập chuỗi cookie Facebook hợp lệ." },
        { status: 400 }
      );
    }

    let cleanCookie = cookie.trim();

    // 1. Tự động chuyển đổi nếu người dùng dán JSON từ Cookie-Editor hoặc J2TEAM Security
    if (cleanCookie.startsWith("[") && cleanCookie.endsWith("]")) {
      try {
        const parsed = JSON.parse(cleanCookie);
        if (Array.isArray(parsed)) {
          cleanCookie = parsed
            .filter((c: any) => c.name && c.value)
            .map((c: any) => `${c.name}=${c.value}`)
            .join("; ");
        }
      } catch (e) {}
    }

    // 2. Chuẩn hóa xuống dòng thành dấu chấm phẩy
    cleanCookie = cleanCookie.replace(/[\r\n]+/g, "; ");

    // Kiểm tra các trường cơ bản của Facebook cookie
    const hasCUser = /c_user=(\d+)/.test(cleanCookie);
    const hasXs = /xs=([^;]+)/.test(cleanCookie);

    if (!hasCUser || !hasXs) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Cookie thiếu trường c_user hoặc xs (Do Facebook đánh dấu c_user và xs là HttpOnly nên lệnh console không đọc được). Vui lòng copy dòng 'Cookie:' trong tab Network (F12 -> Network -> F5 -> bấm request đầu tiên -> Request Headers -> Cookie).",
        },
        { status: 400 }
      );
    }

    const cUserMatch = cleanCookie.match(/c_user=(\d+)/);
    const adminUid = cUserMatch ? cUserMatch[1] : "";

    // Thử gửi request kiểm tra tính hợp lệ của cookie tới Facebook
    let adminName = "Quản trị viên Facebook";
    try {
      const fbRes = await fetch("https://m.facebook.com/me", {
        headers: {
          Cookie: cleanCookie,
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        redirect: "follow",
      });

      if (fbRes.ok) {
        const html = await fbRes.text();
        const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
        if (titleMatch && titleMatch[1] && !titleMatch[1].includes("Log in") && !titleMatch[1].includes("Đăng nhập")) {
          adminName = titleMatch[1].replace(/\s*\|\s*Facebook/i, "").trim();
        }
      }
    } catch (fetchErr) {
      console.warn("Could not fetch m.facebook.com/me:", fetchErr);
    }

    // Lưu cookie vào file cấu hình
    const currentConfig = getStoredConfig();
    currentConfig.facebookCookie = cleanCookie;
    currentConfig.facebookAdminUid = adminUid;
    currentConfig.facebookAdminName = adminName;
    currentConfig.facebookCookieUpdatedAt = new Date().toISOString();

    saveConfig(currentConfig);

    return NextResponse.json({
      ok: true,
      adminUid,
      adminName,
      message: `Kết nối Cookie Facebook thành công! Tài khoản: ${adminName} (UID: ${adminUid})`,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error.message || "Lỗi kiểm tra Cookie Facebook" },
      { status: 500 }
    );
  }
}

export async function GET() {
  const cfg = getStoredConfig();
  const hasCookie = Boolean(cfg.facebookCookie);
  return NextResponse.json({
    ok: true,
    hasCookie,
    adminUid: cfg.facebookAdminUid || null,
    adminName: cfg.facebookAdminName || null,
    updatedAt: cfg.facebookCookieUpdatedAt || null,
  });
}
