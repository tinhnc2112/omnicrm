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
 * - Voi moi hoi thoai co tin KHACH moi nhat trong 12 gio qua, do tre =
 *   Conversation.updatedAt - Conversation.lastMessageAt. updatedAt la
 *   luc app luu/xu ly tin (Prisma @updatedAt), lastMessageAt la gio
 *   khach gui tin (gio Meta gui). Tin ve qua push truc tiep co do tre
 *   vai giay toi ~1 phut; tin chi ve qua dong bo poll 15 phut co do tre
 *   gan 15 phut tro len.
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
 * Chi doc du lieu, khong tao don, khong gui tin cho khach.
 */

const WINDOW_HOURS = 12;
const PUSH_LATENCY_MS = 2 * 60 * 1000; // < 2 phut = ve qua push
const POLL_LATENCY_MS = 5 * 60 * 1000; // > 5 phut = chi ve qua poll
const MAX_CONVS = 500;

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

    // 1. Hoi thoai co tin KHACH moi nhat trong 12 gio qua.
    const convs = await prisma.conversation.findMany({
      where: {
        lastMessageSenderType: "CUSTOMER",
        lastMessageAt: { gte: windowStart },
      },
      select: { id: true, lastMessageAt: true, updatedAt: true },
      orderBy: { lastMessageAt: "desc" },
      take: MAX_CONVS,
    });

    let viaPush = 0;
    let viaPoll = 0;
    let ambiguous = 0;
    let lastPushAt: string | null = null;
    let lastPushAtMs = 0;
    let lastMessageAt: string | null = null;
    let minLatencyMin: number | null = null;
    let maxLatencyMin: number | null = null;

    for (const c of convs) {
      const sent = new Date(c.lastMessageAt).getTime();
      const processed = new Date(c.updatedAt).getTime();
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
    if (convs.length > 0) {
      lastMessageAt = new Date(convs[0].lastMessageAt).toISOString();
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
    for (const r of wmRows) {
      const t = new Date(r.value).getTime();
      if (!Number.isNaN(t) && (!lastPollWatermark || t > new Date(lastPollWatermark).getTime())) {
        lastPollWatermark = r.value;
      }
    }

    const totalMessages = convs.length;
    let metaPushing: boolean | null;
    let note: string;
    if (totalMessages === 0) {
      metaPushing = null;
      note =
        "Khong co tin nhan khach nao trong 12 gio qua — chua du du lieu de ket luan Meta co day hay khong.";
    } else if (viaPush > 0) {
      metaPushing = true;
      note = `Meta dang day tin thang ve app: ${viaPush}/${totalMessages} tin khach co do tre duoi 2 phut.`;
    } else {
      metaPushing = false;
      note = `Khong co tin khach nao ve qua push trong 12 gio qua (${totalMessages} tin, tat ca do tre tren 5 phut hoac khong xac dinh) — Meta co the dang chan day; tin van ve qua dong bo 15 phut.`;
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
      viaPush,
      viaPoll,
      ambiguous,
      lastPushAt,
      lastMessageAt,
      lastPushMarker,
      lastPollWatermark,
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
