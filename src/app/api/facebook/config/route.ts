import { NextRequest, NextResponse } from "next/server";
import {
  getFbWebhookConfig,
  saveFbWebhookConfig,
  getAllConnectedPages,
  publicConnectedPages,
  addOrUpdateConnectedPage,
  removeConnectedPage,
  toggleConnectedPage,
} from "@/lib/webhookConfig";
import { canonicalFacebookWebhookUrl, isCompleteWebhookUrl, isStaleBackendWebhookUrl, normalizePublicDomain } from "@/lib/facebookWebhookUrl";
import { validatePublicDomain } from "@/lib/securityUtils";

export async function GET(req: NextRequest) {
  const config = await getFbWebhookConfig();
  const webhookUrl = canonicalFacebookWebhookUrl(config.fbWorkerUrl);
  return NextResponse.json({
    // Bao mat: khong bao gio tra Verify Token ve frontend; chi bao da luu hay chua.
    hasVerifyToken: Boolean(config.verifyToken),
    // Bao mat: tuong tu — khong bao gio tra App Secret ve frontend.
    hasAppSecret: Boolean(config.appSecret),
    publicDomain: isStaleBackendWebhookUrl(config.publicDomain) ? "" : config.publicDomain,
    fbWorkerUrl: config.fbWorkerUrl,
    hasWorkerPullSecret: Boolean(config.fbWorkerPullSecret),
    pageId: config.pageId,
    pageName: config.pageName,
    pageAvatar: config.pageAvatar,
    connectedAt: config.connectedAt,
    connectedPages: await publicConnectedPages(config.connectedPages),
    webhookUrl,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, pageId, isActive, page } = body;

    if (action === "ADD_PAGE" && page) {
      const updatedPages = await addOrUpdateConnectedPage({
        pageId: page.pageId,
        pageName: page.pageName,
        pageAccessToken: page.pageAccessToken,
        pageAvatar: page.pageAvatar || "",
        connectedAt: new Date().toISOString(),
        isActive: true,
      });
      return NextResponse.json({ success: true, connectedPages: await publicConnectedPages() });
    }

    if (action === "REMOVE_PAGE" && pageId) {
      await removeConnectedPage(pageId);
      // Bao mat: chi tra danh sach cong khai (khong kem Page Access Token).
      return NextResponse.json({ success: true, connectedPages: await publicConnectedPages() });
    }

    if (action === "TOGGLE_PAGE" && pageId !== undefined) {
      await toggleConnectedPage(pageId, Boolean(isActive));
      // Bao mat: chi tra danh sach cong khai (khong kem Page Access Token).
      return NextResponse.json({ success: true, connectedPages: await publicConnectedPages() });
    }

    const { verifyToken, publicDomain, pageAccessToken, pageId: pId, pageName, pageAvatar, appSecret } = body;
    if (publicDomain && !validatePublicDomain(publicDomain)) {
      return NextResponse.json(
        { success: false, error: "Tên miền công khai phải dùng HTTPS (chỉ localhost mới được dùng HTTP)." },
        { status: 400 }
      );
    }

    const updated = await saveFbWebhookConfig({
      verifyToken: verifyToken ? verifyToken.trim() : undefined,
      // App Secret: chi gui khi co gia tri moi (o nhap de trong o trang Cai
      // dat = khong gui key -> undefined -> giu nguyen). Gui chuoi rong co
      // chu dich (nut "Xoa App Secret da luu") = xoa: luu "" vao AppConfig,
      // doc len "" la falsy nen getFbWebhookConfig tra undefined.
      appSecret: appSecret !== undefined ? String(appSecret).trim() : undefined,
      // publicDomain is only the app origin for attachments. A stale
      // complete webhook URL is not an origin; clear it instead of
      // showing the old backend Worker as the Meta callback.
      publicDomain: publicDomain
        ? isStaleBackendWebhookUrl(publicDomain) || isCompleteWebhookUrl(publicDomain)
          ? ""
          : normalizePublicDomain(publicDomain)
        : undefined,
      pageAccessToken: pageAccessToken ? pageAccessToken.trim() : undefined,
      pageId: pId ? pId.trim() : undefined,
      pageName: pageName ? pageName.trim() : undefined,
      pageAvatar: pageAvatar ? pageAvatar.trim() : undefined,
      connectedAt: pId ? new Date().toISOString() : undefined,
    });

    if (pId && pageAccessToken) {
      await addOrUpdateConnectedPage({
        pageId: pId.trim(),
        pageName: (pageName || "Fanpage Facebook").trim(),
        pageAccessToken: pageAccessToken.trim(),
        pageAvatar: pageAvatar || "",
        connectedAt: new Date().toISOString(),
        isActive: true,
      });
    }

    const webhookUrl = canonicalFacebookWebhookUrl(updated.fbWorkerUrl);
    // Bao mat (audit 03/12): chi loai pageAccessToken + verifyToken la CHUA DU —
    // getFbWebhookConfig() con tra ca fbWorkerPullSecret + appSecret, phai
    // boc ca 2 truong do ra khoi response thi frontend moi khong thay secret.
    const {
      pageAccessToken: _removed,
      verifyToken: _verifyRemoved,
      fbWorkerPullSecret: _pullRemoved,
      appSecret: _appSecretRemoved,
      ...safeConfig
    } = updated as any;

    return NextResponse.json({
      success: true,
      config: {
        ...safeConfig,
        connectedPages: await publicConnectedPages(updated.connectedPages),
        webhookUrl,
      },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
