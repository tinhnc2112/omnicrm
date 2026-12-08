import { NextRequest, NextResponse } from "next/server";
import { reconcileMissingAutoOrders } from "@/lib/autoOrderFromPhone";
import {
  fastSyncLatestConversationsDetailed,
  syncCommentsFromMeta,
} from "@/lib/realConversationsStore";
import { pullWorkerMessages } from "@/lib/fbWebhookPull";
import { getPrisma } from "@/lib/prisma";
import { getFbWebhookConfig } from "@/lib/webhookConfig";
import { refreshSpxTrackingIfDue } from "@/lib/spxTrackingRefresh";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/reconcile-auto-orders
 *
 * Luoi tu kiem soat doc lap voi viec mo app:
 * 1) Keo D1 webhook backup.
 * 2) Dong bo hoi thoai Graph theo watermark, lap toi da 3 vong 40s de
 *    bat kip moc cu neu ton dong.
 * 3) Dong bo binh luan ca 2 Trang (bai thuong + bai an; bai ads khi da
 *    cau hinh ads_read).
 * 4) Quet lai SDT 48h va tao don bu chong trung.
 * 5) Lam moi hanh trinh SPX cho don cho lay/dang giao (throttle 10 phut,
 *    lease chong chay trung) de the thong bao vao timeline hoi thoai.
 *    Loi SPX chi ghi health/error, khong lam gay dong bo tin nhan.
 *
 * Cloudflare Worker goi endpoint nay moi 5 phut bang scheduled handler;
 * Vercel Cron daily la lop du phong. Neu watermark/binh luan chua bat
 * kip, response ok=false + log [sync-health] STALE de khong im lang bo
 * sot khach.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") || "";
  const ua = (req.headers.get("user-agent") || "").toLowerCase();
  const bearerOk = !!secret && auth === `Bearer ${secret}`;
  const isVercelCron = ua.includes("vercel-cron");
  const pullHeader = req.headers.get("x-pull-secret") || "";
  const cfg = await getFbWebhookConfig().catch(() => null);
  const pullSecret = cfg?.fbWorkerPullSecret || "";
  const pullOk = !!pullSecret && pullHeader === pullSecret;
  if (secret && !bearerOk && !isVercelCron && !pullOk) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!secret) {
    console.warn(
      "[cron reconcile-auto-orders] CRON_SECRET chua cau hinh — chap nhan request; Worker pull secret duoc chap nhan khi co."
    );
  }

  const startedAt = Date.now();
  try {
    const workerPull = await pullWorkerMessages().catch((err) => {
      console.warn("[cron reconcile-auto-orders] keo D1 loi:", err);
      return { pulled: 0, added: 0, skipped: true };
    });

    const conversationRounds = [];
    for (let round = 0; round < 3; round++) {
      const sync = await fastSyncLatestConversationsDetailed();
      conversationRounds.push(sync);
      const allReached =
        sync.pages.length > 0 &&
        sync.pages.every((page) => page.reachedWatermark && !page.error);
      if (allReached || !sync.leaseHeld || Date.now() - startedAt > 150000) break;
    }
    const lastConversationSync = conversationRounds[conversationRounds.length - 1];
    const conversationsCaughtUp =
      !!lastConversationSync &&
      lastConversationSync.pages.length > 0 &&
      lastConversationSync.pages.every((page) => page.reachedWatermark && !page.error);

    const comments = await syncCommentsFromMeta(true);
    const commentsCaughtUp = !comments.error && comments.pages.every((page) => !page.error);
    const reconcile = await reconcileMissingAutoOrders();
    const spxTracking = await refreshSpxTrackingIfDue().catch((err) => {
      console.warn("[cron reconcile-auto-orders] lam moi SPX loi:", err);
      return {
        ok: false,
        skipped: false,
        reason: "error",
        stale: true,
        lastAttemptAt: null,
        lastSuccessAt: null,
        lastError: String(err?.message || err),
      };
    });
    const caughtUp = conversationsCaughtUp && commentsCaughtUp && !reconcile.scannedTruncated;

    // Tom tat don hom nay theo gio Viet Nam (chi ma/gio/trang thai/nguon,
    // khong ten/SDT) de doi chieu nhanh va phat hien lech so don.
    const nowVn = new Date(Date.now() + 7 * 60 * 60 * 1000);
    const todayStartUtc = new Date(
      Date.UTC(nowVn.getUTCFullYear(), nowVn.getUTCMonth(), nowVn.getUTCDate()) -
        7 * 60 * 60 * 1000
    );
    const todayOrders = await getPrisma().order.findMany({
      where: { createdAt: { gte: todayStartUtc } },
      select: {
        code: true,
        status: true,
        createdAt: true,
        channelId: true,
        internalNote: true,
        items: { select: { id: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    const orderSummary = {
      dateVN: nowVn.toISOString().slice(0, 10),
      count: todayOrders.length,
      orders: todayOrders.map((order: any) => ({
        code: order.code,
        status: order.status,
        createdAt: order.createdAt.toISOString(),
        channelId: order.channelId,
        itemCount: order.items.length,
        source: String(order.internalNote || "").startsWith("Tự tạo")
          ? "auto"
          : "manual-or-updated",
      })),
    };

    if (!caughtUp) {
      console.error(
        "[sync-health] STALE sau cron:",
        JSON.stringify({
          conversationsCaughtUp,
          commentsCaughtUp,
          reconcileTruncated: !!reconcile.scannedTruncated,
          pages: lastConversationSync?.pages,
          commentPages: comments.pages,
        })
      );
    } else {
      console.log(
        `[sync-health] OK caught-up rounds=${conversationRounds.length} comments=${comments.comments} reconcileCreated=${reconcile.created} todayOrders=${orderSummary.count} spxSkipped=${spxTracking.skipped} spxStale=${spxTracking.stale}`
      );
    }

    return NextResponse.json({
      ok: caughtUp,
      caughtUp,
      durationMs: Date.now() - startedAt,
      workerPull,
      conversationRounds,
      conversationsCaughtUp,
      comments,
      commentsCaughtUp,
      ...reconcile,
      spxTracking,
      orderSummary,
    });
  } catch (err) {
    console.error("[cron reconcile-auto-orders] loi:", err);
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}
