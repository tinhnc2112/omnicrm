import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/authToken";
import {
  allowedFacebookOAuthReturnOrigin,
  buildFacebookOAuthUrl,
  createFacebookOAuthState,
  facebookOAuthRedirectUri,
} from "@/lib/facebookOAuth";

export async function GET(req: NextRequest) {
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });

  const requestOrigin = req.headers.get("origin") || new URL(req.url).origin;
  const returnOrigin = allowedFacebookOAuthReturnOrigin(requestOrigin);
  try {
    const redirectUri = facebookOAuthRedirectUri();
    const state = await createFacebookOAuthState({
      email: session.email,
      returnOrigin,
      redirectUri,
    });
    return NextResponse.redirect(buildFacebookOAuthUrl(state, redirectUri));
  } catch (error: any) {
    const url = new URL("/settings", returnOrigin);
    url.searchParams.set("facebook_oauth_error", String(error?.message || "Không bắt đầu được kết nối Facebook."));
    return NextResponse.redirect(url);
  }
}
