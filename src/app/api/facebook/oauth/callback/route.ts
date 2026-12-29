import { NextRequest, NextResponse } from "next/server";
import {
  consumeFacebookOAuthState,
  exchangeFacebookOAuthCode,
  fetchFacebookOAuthPages,
  saveFacebookOAuthPending,
} from "@/lib/facebookOAuth";

function settingsRedirect(origin: string, params: Record<string, string>) {
  const url = new URL("/settings", origin);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return NextResponse.redirect(url);
}

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code") || "";
  const state = req.nextUrl.searchParams.get("state") || "";
  const metaError =
    req.nextUrl.searchParams.get("error_description") ||
    req.nextUrl.searchParams.get("error_message") ||
    req.nextUrl.searchParams.get("error") ||
    "";

  let returnOrigin = "https://omnicrm-omini6.vercel.app";
  try {
    const record = await consumeFacebookOAuthState(state);
    returnOrigin = record.returnOrigin;
    if (metaError) {
      return settingsRedirect(returnOrigin, {
        facebook_oauth_error: `Facebook chưa cấp quyền: ${metaError}`,
      });
    }
    if (!code) throw new Error("Facebook không trả mã đăng nhập.");

    const userToken = await exchangeFacebookOAuthCode(code, record.redirectUri);
    const pages = await fetchFacebookOAuthPages(userToken, false);
    if (pages.length === 0) {
      throw new Error("Tài khoản Facebook này không quản lý Page nào OmniCRM đọc được.");
    }
    const pendingId = await saveFacebookOAuthPending({
      email: record.email,
      userToken,
      pages: pages.map(({ accessToken: _omit, ...page }) => page),
    });
    return settingsRedirect(returnOrigin, { facebook_oauth: pendingId });
  } catch (error: any) {
    return settingsRedirect(returnOrigin, {
      facebook_oauth_error: String(error?.message || "Không hoàn tất được kết nối Facebook."),
    });
  }
}
