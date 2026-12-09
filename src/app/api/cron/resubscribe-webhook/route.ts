import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cronAuth";

import { metaClient } from "@/lib/metaFacebookClient";
import { getAllConnectedPages } from "@/lib/webhookConfig";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/resubscribe-webhook
 *
 * Dang ky lai Trang nhan webhook Meta (POST /{page-id}/subscribed_apps)
 * bang Page Access Token da luu trong DB (chi dung server-side, khong
 * bao gio tra token ra ngoai). Meta ngung day tin ve Worker tu 02/12
 * 20:41 (nghi do doi Verify Token lam roi dang ky); dang ky lai la buoc
 * khoi phuc duong day tin thoi gian thuc (Meta day -> Worker D1 -> app
 * keo). Truong dang ky: giu nguyen truong hien co + messages,
 * messaging_postbacks, message_reads, message_echoes, feed (binh luan).
 * Feed chi ghi marker can dong bo tay, khong quet nen.
 *
 * Xac thuc: giong cac endpoint cron khac (CRON_SECRET / Vercel Cron;
 * neu chua dat CRON_SECRET thi chap nhan va ghi canh bao).
 */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  try {
    const pages = (await getAllConnectedPages()).filter(
      (p) => p.isActive && p.pageAccessToken && p.pageId
    );
    const results: { pageId: string; pageName: string; subscribed: boolean; subscribedFields?: string[]; error?: string }[] = [];
    for (const page of pages) {
      try {
        const sub = await metaClient.subscribePageToWebhookDetailed(page.pageId, page.pageAccessToken);
        results.push({ pageId: page.pageId, pageName: page.pageName, subscribed: sub.success, subscribedFields: sub.subscribedFields });
        console.log(`[cron resubscribe-webhook] ${page.pageName} (${page.pageId}): ${sub.success ? "OK" : "FAIL"}`);
      } catch (e: any) {
        results.push({
          pageId: page.pageId,
          pageName: page.pageName,
          subscribed: false,
          error: e?.message || "unknown",
        });
        console.warn(`[cron resubscribe-webhook] ${page.pageName} (${page.pageId}) loi:`, e?.message || e);
      }
    }
    return NextResponse.json({ ok: true, pages: results });
  } catch (err) {
    console.error("[cron resubscribe-webhook] loi:", err);
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}
