import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/authToken";
import {
  deleteFacebookOAuthPending,
  fetchFacebookOAuthPages,
  readFacebookOAuthPending,
  verifyFacebookPageToken,
} from "@/lib/facebookOAuth";
import { addOrUpdateConnectedPage, getAllConnectedPages, publicConnectedPages } from "@/lib/webhookConfig";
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

    await deleteFacebookOAuthPending(pendingId);
    return NextResponse.json({
      success: true,
      connected,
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
