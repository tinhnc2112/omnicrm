import { NextRequest, NextResponse } from "next/server";
import { addOrUpdateConnectedPage } from "@/lib/webhookConfig";
import { saveAdsUserToken } from "@/lib/facebookAdsConfig";
import { sanitizeMetaError } from "@/lib/facebookAdsLogic.js";
import { metaClient } from "@/lib/metaFacebookClient";

const DEFAULT_APP_ID = "1166854845794207";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { shortLivedToken, appSecret, appId: inputAppId, autoSave } = body;

    if (!shortLivedToken) {
      return NextResponse.json(
        { success: false, error: "Vui lòng nhập Token ngắn hạn từ Graph API Explorer" },
        { status: 400 }
      );
    }
    if (!appSecret) {
      return NextResponse.json(
        { success: false, error: "Vui lòng nhập App Secret (Khóa bí mật của ứng dụng trong Meta Dashboard)" },
        { status: 400 }
      );
    }

    const appId = String(inputAppId || DEFAULT_APP_ID);

    // Bước 1: Đổi Token ngắn hạn sang Long-lived User Token (60 ngày).
    // Gửi qua POST body để secret/token không nằm trong URL/log.
    const exchangeRes = await fetch("https://graph.facebook.com/v21.0/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "fb_exchange_token",
        client_id: appId,
        client_secret: String(appSecret),
        fb_exchange_token: String(shortLivedToken),
      }),
    });
    const exchangeData = await exchangeRes.json().catch(() => ({}));
    if (!exchangeRes.ok || exchangeData.error || !exchangeData.access_token) {
      return NextResponse.json(
        {
          success: false,
          error: sanitizeMetaError(
            exchangeData.error?.message || "Lỗi khi gia hạn User Token từ Meta",
            [shortLivedToken, appSecret]
          ),
        },
        { status: 400 }
      );
    }
    const longLivedUserToken = String(exchangeData.access_token);

    // Bước 2: Lấy danh sách Page Access Token vĩnh viễn từ Long-lived
    // User Token (token ở header, không ở URL).
    const pagesUrl = new URL("https://graph.facebook.com/v21.0/me/accounts");
    pagesUrl.searchParams.set("fields", "id,name,picture,access_token,tasks");
    pagesUrl.searchParams.set("limit", "50");
    const pagesRes = await fetch(pagesUrl.toString(), {
      headers: { Authorization: `Bearer ${longLivedUserToken}` },
    });
    const pagesData = await pagesRes.json().catch(() => ({}));
    if (!pagesRes.ok || pagesData.error) {
      return NextResponse.json(
        {
          success: false,
          error: sanitizeMetaError(
            pagesData.error?.message || "Lỗi lấy Page Access Token vĩnh viễn",
            [longLivedUserToken]
          ),
        },
        { status: 400 }
      );
    }

    interface ExchangedPage { pageId: string; pageName: string; pageAvatar: string; permanentToken: string; expiresAt: string; }
    const pages: ExchangedPage[] = (pagesData.data || []).map((p: any) => ({
      pageId: p.id,
      pageName: p.name,
      pageAvatar: p.picture?.data?.url || "",
      permanentToken: p.access_token,
      expiresAt: "Vĩnh viễn (Never Expire)",
    }));

    const warnings: string[] = [];
    let ads: any = null;
    const webhookSubscriptions: any[] = [];

    if (autoSave && pages.length > 0) {
      for (const p of pages) {
        await addOrUpdateConnectedPage({
          pageId: p.pageId,
          pageName: p.pageName,
          pageAccessToken: p.permanentToken,
          pageAvatar: p.pageAvatar,
          connectedAt: new Date().toISOString(),
          isActive: true,
        });
      }

      // Bước 3 (mới): giữ Long-lived User Token cho quảng cáo nếu có
      // ads_read + tự lấy toàn bộ ad account dùng được. Lỗi ở bước này
      // KHÔNG phá luồng đổi Page token ở trên, chỉ trả cảnh báo an toàn.
      try {
        const adsResult = await saveAdsUserToken({
          userToken: longLivedUserToken,
          appId,
          appSecret: String(appSecret),
          source: "exchange-token",
        });
        ads = {
          saved: adsResult.saved,
          hasAdsRead: adsResult.hasAdsRead,
          accounts: adsResult.accounts,
          warning: adsResult.warning,
          status: adsResult.status,
        };
        if (adsResult.warning) warnings.push(adsResult.warning);
      } catch (err: any) {
        const warning = `Đổi Page token thành công nhưng chưa lưu được cấu hình quảng cáo: ${sanitizeMetaError(err, [longLivedUserToken, appSecret])}`;
        warnings.push(warning);
        ads = { saved: false, hasAdsRead: false, accounts: [], warning };
      }

      // Bước 4: đăng ký webhook gồm feed (bình luận) mà không làm mất
      // các trường Messenger hiện có.
      for (const p of pages) {
        try {
          const sub = await metaClient.subscribePageToWebhookDetailed(
            p.pageId,
            p.permanentToken
          );
          webhookSubscriptions.push({
            pageId: p.pageId,
            pageName: p.pageName,
            success: sub.success,
            subscribedFields: sub.subscribedFields,
          });
          if (!sub.success) {
            warnings.push(`Trang ${p.pageName}: Meta chưa xác nhận đăng ký webhook feed.`);
          }
        } catch (err: any) {
          webhookSubscriptions.push({
            pageId: p.pageId,
            pageName: p.pageName,
            success: false,
            error: sanitizeMetaError(err, [p.permanentToken]),
          });
          warnings.push(
            `Trang ${p.pageName}: chưa đăng ký được webhook feed (${sanitizeMetaError(err, [p.permanentToken])}). Bình luận vẫn về khi bấm Đồng bộ.`
          );
        }
      }
    } else if (!autoSave) {
      warnings.push(
        "Chưa bật tự lưu nên User Token quảng cáo chưa được lưu. Bật tự lưu và đổi lại, hoặc nhập trong Cài đặt → Quảng cáo."
      );
    }

    // Bao mat: KHONG tra longLivedUserToken ve frontend bao gio.
    // permanentToken chi tra khi autoSave TAT (copy tay).
    const responsePages = pages.map((p) => {
      if (autoSave) {
        const { permanentToken: _omit, ...rest } = p;
        return rest;
      }
      return p;
    });

    return NextResponse.json({
      success: true,
      pages: responsePages,
      count: pages.length,
      saved: Boolean(autoSave),
      ads,
      webhookSubscriptions,
      warnings,
      message: `Đã đổi thành công ${pages.length} Page Access Token vĩnh viễn!${autoSave ? " Đã tự động cập nhật vào CRM." : ""}${ads?.saved ? ` Đã lưu User Token quảng cáo (${ads.accounts.length} tài khoản).` : ""}`,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: sanitizeMetaError(error) || "Lỗi xử lý đổi Token" },
      { status: 500 }
    );
  }
}
