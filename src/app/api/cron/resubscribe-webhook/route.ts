import { NextRequest, NextResponse } from "next/server";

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
 * keo). Truong dang ky: messages, messaging_postbacks, message_reads,
 * message_echoes.
 *
 * Xac thuc: giong cac endpoint cron khac (CRON_SECRET / Vercel Cron;
 * neu chua dat CRON_SECRET thi chap nhan va ghi canh bao).
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") || "";
  const ua = (req.headers.get("user-agent") || "").toLowerCase();
  const bearerOk = !!secret && auth === `Bearer ${secret}`;
  const isVercelCron = ua.includes("vercel-cron");

  if (secret && !bearerOk && !isVercelCron) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  if (!secret) {
    console.warn(
      "[cron resubscribe-webhook] CRON_SECRET chua cau hinh — chap nhan request, nen dat CRON_SECRET tren Vercel."
    );
  }

  try {
    const pages = (await getAllConnectedPages()).filter(
      (p) => p.isActive && p.pageAccessToken && p.pageId
    );
    const results: { pageId: string; pageName: string; subscribed: boolean; error?: string }[] = [];
    for (const page of pages) {
      try {
        const ok = await metaClient.subscribePageToWebhook(page.pageId, page.pageAccessToken);
        results.push({ pageId: page.pageId, pageName: page.pageName, subscribed: ok });
        console.log(`[cron resubscribe-webhook] ${page.pageName} (${page.pageId}): ${ok ? "OK" : "FAIL"}`);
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
