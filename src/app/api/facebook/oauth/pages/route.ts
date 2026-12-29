import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/authToken";
import {
  deleteFacebookOAuthPending,
  fetchFacebookOAuthPages,
  readFacebookOAuthPending,
  verifyFacebookPageToken,
} from "@/lib/facebookOAuth";
import { addOrUpdateConnectedPage, getAllConnectedPages, publicConnectedPages } from "@/lib/webhookConfig";
import { getFbWebhookConfig } from "@/lib/webhookConfig";
import { saveAdsUserToken } from "@/lib/facebookAdsConfig";
import { metaClient } from "@/lib/metaFacebookClient";
import { sanitizeMetaError } from "@/lib/facebookAdsLogic.js";

async function requireSession(req: NextRequest) {
  return verifySession(req.cookies.get(SESSION_COOKIE)?.value);
}

export async function GET(req: NextRequest) {
  const session = await requireSession(req);
  if (!session) return NextResponse.json({ success: false, error: "Chưa đăng nhập" }, { status: 401 });
  try {
    const pendingId = req.nextUrl.searchParams.get("pending") || "";
    const pending = await readFacebookOAuthPending(pendingId, session.email);
    const connectedIds = new Set((await getAllConnectedPages()).map((p) => p.pageId));
    return NextResponse.json({
      success: true,
      pages: pending.pages.map((page) => ({
        ...page,
        alreadyConnected: connectedIds.has(page.pageId),
      })),
      expiresAt: pending.expiresAt,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: String(error?.message || "Không đọc được danh sách Page.") },
      { status: 400 }
    );
  }
}

export async function POST(req: NextRequest) {
  const session = await requireSession(req);
  if (!session) return NextResponse.json({ success: false, error: "Chưa đăng nhập" }, { status: 401 });

  let pendingId = "";
  try {
    const body = await req.json().catch(() => ({}));
    pendingId = String(body.pendingId || "");
    const selectedPageIds: string[] = Array.isArray(body.pageIds)
      ? [...new Set<string>(body.pageIds.map((id: unknown): string => String(id).trim()).filter((id: string) => Boolean(id)))]
      : [];
    if (selectedPageIds.length === 0) {
      return NextResponse.json(
        { success: false, error: "Anh chọn ít nhất một Page để kết nối." },
        { status: 400 }
      );
    }

    const pending = await readFacebookOAuthPending(pendingId, session.email);
    const allowedIds = new Set(pending.pages.map((p) => p.pageId));
    if (selectedPageIds.some((id) => !allowedIds.has(id))) {
      throw new Error("Page đã chọn không nằm trong danh sách tài khoản Facebook vừa cấp quyền.");
    }

    // Re-fetch with Page tokens only at connection time. The pending record
    // holds the encrypted long-lived user token, never Page tokens in UI.
    const accountPages = await fetchFacebookOAuthPages(pending.userToken, true);
    const byId = new Map(accountPages.map((p) => [p.pageId, p]));

    const connected: Array<{ pageId: string; pageName: string; webhookSubscribed: boolean }> = [];
    const warnings: string[] = [];

    for (const pageId of selectedPageIds) {
      const page = byId.get(pageId);
      if (!page) throw new Error(`Không tìm thấy Page ${pageId} trong quyền vừa cấp; chưa cập nhật Page này.`);
      await verifyFacebookPageToken(page.pageId, page.accessToken);

      // Only after Meta confirms this token belongs to the selected Page do
      // we replace that Page's stored token. Other Pages stay untouched.
      await addOrUpdateConnectedPage({
        pageId: page.pageId,
        pageName: page.pageName,
        pageAccessToken: page.accessToken,
        pageAvatar: page.pageAvatar,
        connectedAt: new Date().toISOString(),
        isActive: true,
      });

      let webhookSubscribed = false;
      try {
        const sub = await metaClient.subscribePageToWebhookDetailed(page.pageId, page.accessToken);
        webhookSubscribed = Boolean(sub.success);
        if (!webhookSubscribed) {
          warnings.push(`Page ${page.pageName}: đã kết nối nhưng Meta chưa xác nhận đăng ký webhook.`);
        }
      } catch (error: any) {
        warnings.push(
          `Page ${page.pageName}: đã kết nối nhưng chưa đăng ký được webhook (${sanitizeMetaError(error, [page.accessToken])}).`
        );
      }
      connected.push({ pageId: page.pageId, pageName: page.pageName, webhookSubscribed });
    }

    // Save the same long-lived user token for ads_read (best effort):
    // it lets manual sync find ad accounts/campaigns/ads and their
    // post IDs (incl. dark posts); comments are then read with the
    // Page token. A token without ads_read never overwrites the
    // stored ads config, and failure here never blocks Page connect.
    let ads: any = null;
    try {
      const cfg = await getFbWebhookConfig().catch(() => null);
      const adsResult = await saveAdsUserToken({
        userToken: pending.userToken,
        appId: "1166854845794207",
        appSecret: (cfg as any)?.appSecret || process.env.FACEBOOK_APP_SECRET,
        source: "oauth",
      });
      ads = adsResult.status;
      if (adsResult.warning) warnings.push(adsResult.warning);
      if (adsResult.saved && adsResult.accounts.length > 0) {
        warnings.push(
          `Đã lưu quyền quảng cáo (ads_read): ${adsResult.accounts.length} tài khoản quảng cáo. Bấm Đồng bộ ở Hộp thư để lấy bình luận quảng cáo; bình luận có số điện thoại sẽ tự tạo đơn chờ xử lý.`
        );
      }
    } catch (error: any) {
      warnings.push(
        `Đã kết nối Page nhưng chưa lưu được quyền quảng cáo ads_read: ${sanitizeMetaError(error, [pending.userToken])}`
      );
    }

    await deleteFacebookOAuthPending(pendingId);
    return NextResponse.json({
      success: true,
      connected,
      ads,
      warnings,
      connectedPages: await publicConnectedPages(),
      message: `Đã kết nối ${connected.length} Page bằng đăng nhập Facebook.`,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: sanitizeMetaError(error) || "Không kết nối được Page đã chọn." },
      { status: 400 }
    );
  }
}
