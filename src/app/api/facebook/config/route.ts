import { NextRequest, NextResponse } from "next/server";
import {
  getFbWebhookConfig,
  saveFbWebhookConfig,
  getAllConnectedPages,
  addOrUpdateConnectedPage,
  removeConnectedPage,
  toggleConnectedPage,
} from "@/lib/webhookConfig";

export async function GET(req: NextRequest) {
  const config = getFbWebhookConfig();
  const domain = config.publicDomain || req.nextUrl.origin;
  const webhookUrl = `${domain}/api/webhooks/facebook`;
  const connectedPages = getAllConnectedPages();

  return NextResponse.json({
    verifyToken: config.verifyToken,
    publicDomain: config.publicDomain,
    pageAccessToken: config.pageAccessToken,
    pageId: config.pageId,
    pageName: config.pageName,
    pageAvatar: config.pageAvatar,
    connectedAt: config.connectedAt,
    connectedPages,
    webhookUrl,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, pageId, isActive, page } = body;

    if (action === "ADD_PAGE" && page) {
      const updatedPages = addOrUpdateConnectedPage({
        pageId: page.pageId,
        pageName: page.pageName,
        pageAccessToken: page.pageAccessToken,
        pageAvatar: page.pageAvatar || "",
        connectedAt: new Date().toISOString(),
        isActive: true,
      });
      return NextResponse.json({ success: true, connectedPages: updatedPages });
    }

    if (action === "REMOVE_PAGE" && pageId) {
      const updatedPages = removeConnectedPage(pageId);
      return NextResponse.json({ success: true, connectedPages: updatedPages });
    }

    if (action === "TOGGLE_PAGE" && pageId !== undefined) {
      const updatedPages = toggleConnectedPage(pageId, Boolean(isActive));
      return NextResponse.json({ success: true, connectedPages: updatedPages });
    }

    const { verifyToken, publicDomain, pageAccessToken, pageId: pId, pageName, pageAvatar } = body;

    const updated = saveFbWebhookConfig({
      verifyToken: verifyToken ? verifyToken.trim() : undefined,
      publicDomain: publicDomain ? publicDomain.trim() : undefined,
      pageAccessToken: pageAccessToken ? pageAccessToken.trim() : undefined,
      pageId: pId ? pId.trim() : undefined,
      pageName: pageName ? pageName.trim() : undefined,
      pageAvatar: pageAvatar ? pageAvatar.trim() : undefined,
      connectedAt: pId ? new Date().toISOString() : undefined,
    });

    if (pId && pageAccessToken) {
      addOrUpdateConnectedPage({
        pageId: pId.trim(),
        pageName: (pageName || "Fanpage Facebook").trim(),
        pageAccessToken: pageAccessToken.trim(),
        pageAvatar: pageAvatar || "",
        connectedAt: new Date().toISOString(),
        isActive: true,
      });
    }

    const domain = updated.publicDomain || req.nextUrl.origin;
    const webhookUrl = `${domain}/api/webhooks/facebook`;
    const connectedPages = getAllConnectedPages();

    return NextResponse.json({
      success: true,
      config: {
        ...updated,
        connectedPages,
        webhookUrl,
      },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
