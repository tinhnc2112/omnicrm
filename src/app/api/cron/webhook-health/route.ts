import { NextRequest, NextResponse } from "next/server";


import { getPrisma } from "@/lib/prisma";


export const dynamic = "force-dynamic";


/**
 * GET /api/cron/webhook-health
 *
 * Kiem tra buoi sang xem Meta co day tin nhan thang ve app (webhook push)
 * hay khong, de chac chan Meta khong chan duong day tin.
 *
 * Cach do (khong can migration, chi dung truong da co):
 *
 * - Dem TIN NHAN theo nguoi gui (message-level, khong phai conversation):
 *   tin KHACH (senderType CUSTOMER, createdAt trong 12 gio qua) la so tin
 *   khach gui that; tin AGENT la so tin Trang tra loi. Dem ca so hoi thoai
 *   rieng biet co tin khach. (Ban cu dem hoi thoai co lastMessageSenderType
 *   = CUSTOMER nen bo sot moi hoi thoai ma Trang da tra loi sau tin khach —
 *   do la loi dem thieu nghiem trong, da sua o day.)
 *
 * - Do tre theo hoi thoai: voi moi hoi thoai, lay tin KHACH moi nhat (khong
 *   phai tin cuoi cung — tin cuoi co the la Trang tra loi), do tre =
 *   Conversation.updatedAt - createdAt cua tin khach do. updatedAt la luc
 *   app luu/xu ly tin (Prisma @updatedAt), createdAt la gio khach gui tin
 *   (gio Meta gui). Tin ve qua push truc tiep co do tre vai giay toi ~1
 *   phut; tin chi ve qua dong bo poll 15 phut co do tre gan 15 phut tro len.
 *
 * - Moc chinh xac AppConfig fb_webhook_last_push_at (ghi boi
 *   handleIncomingWebhookMessage moi khi co tin ve qua duong webhook —
 *   ca day thang lan keo tu D1) lam tin hieu chinh xac ve sau; neu moc
 *   nay moi trong cua so ma do tre hoi thoai bi nhieu thi uu tien moc.
 *
 * Han che: do tre hoi thoai co the bi nhieu neu co tac dong khac len
 * hoi thoai sau khi tin duoc luu (doi tag, danh dau da doc); vi vay
 * ket luan dua tren mau so chung (nhieu tin), khong dua tren 1 tin.
 * Neu khong co tin khach nao trong cua so thi tra metaPushing: null
 * (khong du du lieu de ket luan).
 *
 * Xac thuc: giong cac endpoint cron khac (CRON_SECRET / Vercel Cron;
 * neu chua dat CRON_SECRET thi chap nhan va ghi canh bao).
 *
 * Chi doc du lieu, khong tao don, khong gui tin cho khach.
 *
 */


const WINDOW_HOURS = 12;

const PUSH_LATENCY_MS = 2 * 60 * 1000; // < 2 phut = ve qua push

const POLL_LATENCY_MS = 5 * 60 * 1000; // > 5 phut = chi ve qua poll

const MAX_MSGS = 5000;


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
      "[cron webhook-health] CRON_SECRET chua cau hinh — chap nhan request, nen dat CRON_SECRET tren Vercel."
    );
  }

  try {
    const prisma = getPrisma();

    const now = Date.now();

    const windowStart = new Date(now - WINDOW_HOURS * 60 * 60 * 1000);

    // 1. Dem TIN NHAN theo nguoi gui trong 12 gio qua (message-level).
    //    Tin khach: senderType CUSTOMER. Tin Trang tra loi: senderType AGENT.
    const customerMsgs = await prisma.message.findMany({
      where: {
        senderType: "CUSTOMER",
        createdAt: { gte: windowStart },
      },
      select: { id: true, conversationId: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: MAX_MSGS,
    });

    const outgoingAgentMessages = await prisma.message.count({
      where: {
        senderType: "AGENT",
        createdAt: { gte: windowStart },
      },
    });

    // So hoi thoai rieng biet co it nhat 1 tin khach trong cua so.
    const convIds = new Set<string>(customerMsgs.map((m) => m.conversationId));
    const totalConversations = convIds.size;

    // Tin KHACH moi nhat cua moi hoi thoai (de do tre).
    const latestCustomerByConv = new Map<string, number>();
    for (const m of customerMsgs) {
      const t = new Date(m.createdAt).getTime();
      const prev = latestCustomerByConv.get(m.conversationId);
      if (prev === undefined || t > prev) {
        latestCustomerByConv.set(m.conversationId, t);
      }
    }

    // updatedAt cua cac hoi thoai do (luc app luu/xu ly tin gan nhat).
    const convRows = await prisma.conversation.findMany({
      where: { id: { in: [...convIds] } },
      select: { id: true, updatedAt: true },
    });
    const updatedByConv = new Map<string, number>(
      convRows.map((c) => [c.id, new Date(c.updatedAt).getTime()])
    );

    let viaPush = 0;
    let viaPoll = 0;
    let ambiguous = 0;
    let lastPushAt: string | null = null;
    let lastPushAtMs = 0;
    let lastMessageAt: string | null = null;
    let minLatencyMin: number | null = null;
    let maxLatencyMin: number | null = null;

    for (const [convId, sent] of latestCustomerByConv) {
      const processed = updatedByConv.get(convId);
      if (processed === undefined) continue;
      const latencyMin = (processed - sent) / 60000;
      if (minLatencyMin === null || latencyMin < minLatencyMin) minLatencyMin = latencyMin;
      if (maxLatencyMin === null || latencyMin > maxLatencyMin) maxLatencyMin = latencyMin;
      if (processed - sent < PUSH_LATENCY_MS) {
        viaPush++;
        if (processed > lastPushAtMs) {
          lastPushAtMs = processed;
          lastPushAt = new Date(processed).toISOString();
        }
      } else if (processed - sent > POLL_LATENCY_MS) {
        viaPoll++;
      } else {
        ambiguous++;
      }
    }

    if (customerMsgs.length > 0) {
      lastMessageAt = new Date(customerMsgs[0].createdAt).toISOString();
    }

    // 2. Moc push chinh xac (ghi boi webhook handler, neu co).
    const pushRow = await prisma.appConfig.findUnique({
      where: { key: "fb_webhook_last_push_at" },
    });

    const lastPushMarker = pushRow?.value || null;

    const lastPushMarkerMs = lastPushMarker ? new Date(lastPushMarker).getTime() : NaN;

    const pushMarkerRecent =
      !Number.isNaN(lastPushMarkerMs) && lastPushMarkerMs >= windowStart.getTime();

    // 3. Moc poll (watermark moi nhat) — de doi chieu.
    const wmRows = await prisma.appConfig.findMany({
      where: { key: { startsWith: "fb_poll_watermark_" } },
      select: { key: true, value: true },
    });

    let lastPollWatermark: string | null = null;
    const pollWatermarks: Record<string, string> = {};
    for (const r of wmRows) {
      pollWatermarks[r.key.replace("fb_poll_watermark_", "")] = r.value;
      const t = new Date(r.value).getTime();
      if (!Number.isNaN(t) && (!lastPollWatermark || t > new Date(lastPollWatermark).getTime())) {
        lastPollWatermark = r.value;
      }
    }

    const syncRows = await prisma.appConfig.findMany({
      where: {
        key: {
          in: [
            "fb_last_synced_at",
            "fb_sync_last_attempt_at",
            "fb_sync_last_success_at",
            "fb_sync_last_error",
            "fb_comments_last_synced_at",
            "fb_comments_last_success_at",
            "fb_comments_last_error",
            "fb_ads_account_id",
            "fb_ads_user_token",
          ],
        },
      },
      select: { key: true, value: true },
    });
    const syncCfg = new Map(syncRows.map((r: any) => [r.key, r.value]));
    const syncLastSuccessAt = syncCfg.get("fb_sync_last_success_at") || null;
    const commentsLastSuccessAt = syncCfg.get("fb_comments_last_success_at") || null;
    const syncStale =
      !syncLastSuccessAt || now - new Date(syncLastSuccessAt).getTime() > 15 * 60 * 1000;
    const commentsStale =
      !commentsLastSuccessAt ||
      now - new Date(commentsLastSuccessAt).getTime() > 15 * 60 * 1000;

    const nowVn = new Date(now + 7 * 60 * 60 * 1000);
    const todayStartUtc = new Date(
      Date.UTC(nowVn.getUTCFullYear(), nowVn.getUTCMonth(), nowVn.getUTCDate()) -
        7 * 60 * 60 * 1000
    );
    const todayOrders = await prisma.order.findMany({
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

    // totalMessages = so TIN KHACH trong cua so (message-level).
    // viaPush/viaPoll/ambiguous = so HOI THOAI (phan loai theo tin khach moi nhat).
    const totalMessages = customerMsgs.length;

    let metaPushing: boolean | null;
    let note: string;

    if (totalMessages === 0) {
      metaPushing = null;
      note =
        "Khong co tin nhan khach nao trong 12 gio qua — chua du du lieu de ket luan Meta co day hay khong.";
    } else if (viaPush > 0) {
      metaPushing = true;
      note = `Meta dang day tin thang ve app: ${viaPush}/${totalConversations} hoi thoai co tin khach ve qua push (do tre duoi 2 phut).`;
    } else {
      metaPushing = false;
      note = `Khong co tin khach nao ve qua push trong 12 gio qua (${totalMessages} tin khach / ${totalConversations} hoi thoai, tat ca do tre tren 5 phut hoac khong xac dinh) — Meta co the dang chan day; tin phai ve qua dong bo dinh ky 5 phut.`;
    }

    // Neu moc push chinh xac noi rang co push gan day thi uu tien tin hieu do
    // (do tre hoi thoai co the bi nhieu boi doc tin/tag sau khi luu).
    if (pushMarkerRecent && metaPushing === false) {
      metaPushing = true;
      note =
        "Moc webhook ghi nhan co tin ve qua push trong 12 gio qua (do tre hoi thoai bi nhieu boi tac dong khac len hoi thoai sau khi luu).";
    }

    return NextResponse.json({
      ok: true,
      checkedAt: new Date(now).toISOString(),
      windowHours: WINDOW_HOURS,
      totalMessages,
      totalConversations,
      outgoingAgentMessages,
      viaPush,
      viaPoll,
      ambiguous,
      lastPushAt,
      lastMessageAt,
      lastPushMarker,
      lastPollWatermark,
      pollWatermarks,
      sync: {
        lastSyncedAt: syncCfg.get("fb_last_synced_at") || null,
        lastAttemptAt: syncCfg.get("fb_sync_last_attempt_at") || null,
        lastSuccessAt: syncLastSuccessAt,
        lastError: syncCfg.get("fb_sync_last_error") || "",
        stale: syncStale,
        commentsLastSyncedAt: syncCfg.get("fb_comments_last_synced_at") || null,
        commentsLastSuccessAt,
        commentsLastError: syncCfg.get("fb_comments_last_error") || "",
        commentsStale,
        adsReadConfigured: !!(
          syncCfg.get("fb_ads_account_id") && syncCfg.get("fb_ads_user_token")
        ),
      },
      orderSummary: {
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
      },
      minLatencyMin: minLatencyMin === null ? null : Math.round(minLatencyMin * 10) / 10,
      maxLatencyMin: maxLatencyMin === null ? null : Math.round(maxLatencyMin * 10) / 10,
      metaPushing,
      note,
    });

  } catch (err) {
    console.error("[cron webhook-health] loi:", err);
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }

}
