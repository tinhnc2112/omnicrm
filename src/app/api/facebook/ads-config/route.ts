import { NextRequest, NextResponse } from "next/server";
import {
  checkAdsConnection,
  getPublicAdsStatus,
  saveAdsAccountIds,
  saveAdsUserToken,
} from "@/lib/facebookAdsConfig";
import { sanitizeMetaError } from "@/lib/facebookAdsLogic.js";
import { getFbWebhookConfig } from "@/lib/webhookConfig";
import { metaClient } from "@/lib/metaFacebookClient";

export const dynamic = "force-dynamic";

const DEFAULT_APP_ID = "1166854845794207";

// GET: safe status only — the stored user token is never returned.
export async function GET() {
  try {
    return NextResponse.json({ success: true, ads: await getPublicAdsStatus() });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: sanitizeMetaError(err) },
      { status: 500 }
    );
  }
}

// POST actions:
// - save: { userToken?, accountIds? } write-only token; empty token
//   keeps the stored one, accountIds alone just updates accounts.
// - check: re-validate stored token + refresh account metadata.
// - subscribe_feed: (re)subscribe connected Pages incl. feed field.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "save");
    const config = await getFbWebhookConfig().catch(() => null);
    const appSecret = (config as any)?.appSecret || process.env.FACEBOOK_APP_SECRET;

    if (action === "check") {
      const result = await checkAdsConnection({
        appId: DEFAULT_APP_ID,
        appSecret,
      });
      return NextResponse.json({
        success: result.ok,
        warning: result.warning,
        ads: result.status,
      });
    }

    if (action === "subscribe_feed") {
      const pages = (config?.connectedPages || []).filter(
        (p: any) => p.isActive && p.pageAccessToken && p.pageId
      );
      const results: any[] = [];
      for (const page of pages) {
        try {
          const sub = await metaClient.subscribePageToWebhookDetailed(
            page.pageId,
            page.pageAccessToken
          );
          results.push({
            pageId: page.pageId,
            pageName: page.pageName,
            success: sub.success,
            subscribedFields: sub.subscribedFields,
            previousFields: sub.previousFields,
          });
        } catch (err: any) {
          results.push({
            pageId: page.pageId,
            pageName: page.pageName,
            success: false,
            error: sanitizeMetaError(err, [page.pageAccessToken]),
          });
        }
      }
      return NextResponse.json({
        success: results.length > 0 && results.every((r) => r.success),
        pages: results,
        ads: await getPublicAdsStatus(),
      });
    }

    if (action === "save") {
      const userToken = String(body.userToken || "").trim();
      const accountIds = body.accountIds;
      if (userToken) {
        const result = await saveAdsUserToken({
          userToken,
          accountIds,
          appId: DEFAULT_APP_ID,
          appSecret,
          source: "settings",
        });
        return NextResponse.json({
          success: result.saved,
          warning: result.warning,
          ads: result.status,
        });
      }
      if (accountIds !== undefined) {
        const status = await saveAdsAccountIds(accountIds);
        return NextResponse.json({ success: true, warning: status.warning, ads: status });
      }
      return NextResponse.json(
        { success: false, error: "Chưa nhập User Token hoặc Ad Account ID." },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { success: false, error: "Hành động không hợp lệ." },
      { status: 400 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: sanitizeMetaError(err) },
      { status: 500 }
    );
  }
}
