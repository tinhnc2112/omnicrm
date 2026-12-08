import { NextRequest, NextResponse } from "next/server";
import { addOrUpdateConnectedPage } from "@/lib/webhookConfig";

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

    const appId = inputAppId || DEFAULT_APP_ID;

    // Bước 1: Đổi Token ngắn hạn sang Long-lived User Token (60 ngày)
    const exchangeUrl = `https://graph.facebook.com/v21.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${appId}&client_secret=${appSecret}&fb_exchange_token=${shortLivedToken.trim()}`;
    const exchangeRes = await fetch(exchangeUrl);
    const exchangeData = await exchangeRes.json();

    if (!exchangeRes.ok || exchangeData.error) {
      return NextResponse.json(
        {
          success: false,
          error: exchangeData.error?.message || "Lỗi khi gia hạn User Token từ Meta",
        },
        { status: 400 }
      );
    }

    const longLivedUserToken = exchangeData.access_token;

    // Bước 2: Lấy danh sách Page Access Token vĩnh viễn (Never Expire) từ Long-lived User Token
    const pagesUrl = `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,picture,access_token,tasks&limit=50&access_token=${longLivedUserToken}`;
    const pagesRes = await fetch(pagesUrl);
    const pagesData = await pagesRes.json();

    if (!pagesRes.ok || pagesData.error) {
      return NextResponse.json(
        {
          success: false,
          error: pagesData.error?.message || "Lỗi lấy Page Access Token vĩnh viễn",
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

    // Tùy chọn: Tự động lưu thẳng vào cấu hình CRM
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
    }

    // Bao mat (audit 03/12): KHONG tra token ve frontend khi khong can.
    // - longLivedUserToken: giao dien khong dung toi -> khong tra bao gio.
    // - permanentToken: chi tra khi autoSave TAT (anh can copy tay de luu
    //   o cho khac); khi autoSave BAT (mac dinh) token da luu server-side
    //   nen khong can tra ve, modal chi hien ten trang + nut Dong.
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
      message: `Đã đổi thành công ${pages.length} Page Access Token vĩnh viễn!${autoSave ? " Đã tự động cập nhật vào CRM." : ""}`,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Lỗi xử lý đổi Token" },
      { status: 500 }
    );
  }
}
