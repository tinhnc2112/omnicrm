import { NextRequest, NextResponse } from "next/server";

import { getPrisma } from "@/lib/prisma";
import {
  spxCookieTrackOrder,
  SpxCookieNotConfiguredError,
  SpxCookieSessionExpiredError,
} from "@/lib/spxCookieClient";
import { resolveSpxOrderStatus } from "@/lib/spxOrderStatus";
import { syncSpxConversationEvents } from "@/lib/spxConversationEvents";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/spx-tracking-refresh
 *
 * Lam moi hanh trinh SPX hang ngay cho TAT CA don SPX co ma van don (tru don
 * da huy) — de cot Hanh trinh tu cap nhat ma khong can anh mo trang Don hang.
 *
 * - Cap nhat spxStatusText (chu trang thai / moc moi nhat) da luu, giong
 *   route /api/spx action "track".
 * - TRANG THAI DON DI THEO SPX (doi tu 06/12/2026 theo y anh): SPX bao lay
 *   hang (pickup_time) thi don chuyen sang SHIPPED (Da gui hang); SPX bao
 *   giao thanh cong (delivered_time) thi don chuyen sang DELIVERED; SPX bao
 *   hoan (returned_time) thi don chuyen sang RETURNED. Chi doi khi don con
 *   dang van chuyen (WAITING_SHIPPER / SHIPPED) — xem resolveSpxOrderStatus
 *   trong src/lib/spxOrderStatus.ts. KHONG tao/huy van don.
 * - Chay song song co gioi han (5 don cung luc, 2 lan goi SPX bat dau
 *   cach nhau toi thieu 200ms de khong ham portal), toi da 100 don/lan —
 *   tong don SPX hien chi ~30 nen 1 lan chay phu het; truoc day goi tuan
 *   tu cach nhau 1 giay nen 28 don mat ~29s, 100 don vuot 100s. Cap nhat
 *   DB gom 1 transaction o cuoi thay vi update xen giua moi lan goi.
 *   Gap cookie het han thi DUNG NGAY (khong phat sinh don moi) va ghi
 *   loi vao AppConfig de giao dien biet.
 * - Ket qua ghi vao AppConfig (spx_tracking_last_refresh_*): moc lam moi
 *   cuoi, tom tat so don lam moi/thanh cong/loi/doi trang thai, loi cuoi
 *   (neu co).
 *
 * Xac thuc: giong cac cron khac — neu dat CRON_SECRET thi request phai co
 * Authorization: Bearer <CRON_SECRET> hoac user-agent Vercel-Cron; neu
 * chua dat thi chap nhan + ghi canh bao.
 */

// Don con dang van chuyen — chi nhung don nay moi duoc doi trang thai theo SPX.
const IN_TRANSIT_STATUSES = ["WAITING_SHIPPER", "SHIPPED"];
// Tong don SPX hien chi ~30 — 100 du de 1 lan chay phu het.
const MAX_ORDERS = 100;
// So don SPX goi song song (worker pool, khong them dependency moi).
const CONCURRENCY = 5;
// Khoang cach toi thieu giua 2 lan goi SPX bat dau (chong ham portal).
const MIN_START_GAP_MS = 200;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
      "[cron spx-tracking-refresh] CRON_SECRET chua cau hinh — chap nhan request, nen dat CRON_SECRET tren Vercel."
    );
  }

  const now = Date.now();
  const prisma = getPrisma();

  try {
    const withTracking = await prisma.order.findMany({
      where: { carrierTrackingCode: { not: null } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        code: true,
        status: true,
        carrierProvider: true,
        carrierTrackingCode: true,
        spxStatusText: true,
        customerId: true,
        channelId: true,
        pageId: true,
        customerPhone: true,
        receiverPhone: true,
      },
    });

    // Tat ca don SPX co ma van don, tru don da huy (van don da huy thi tra
    // hanh trinh vo ich). Don DELIVERED / RETURNED van duoc lam moi chu hanh
    // trinh — vd don da giao roi bi tra lai thi lan sau SPX se bao hoan.
    const targets = withTracking
      .filter(
        (o) =>
          (String(o.carrierProvider || "") === "SPX" ||
            String(o.carrierTrackingCode || "")
              .trim()
              .toUpperCase()
              .startsWith("SPX")) &&
          String(o.status) !== "CANCELLED"
      )
      .slice(0, MAX_ORDERS);

    const fetchedResults: Array<{
      code: string;
      ok: boolean;
      statusText?: string | null;
      eventCount?: number;
      statusChangedTo?: string | null;
      conversationEvents?: {
        linked: boolean;
        created: number;
        updated: number;
        unchanged: number;
        kinds: string[];
        reason?: string;
      };
      error?: string;
    } | undefined> = new Array(targets.length);
    // Cap nhat DB gom lai o cuoi (1 transaction) thay vi update xen giua
    // moi lan goi SPX.
    const pendingUpdates: Array<{ id: string; data: Record<string, unknown> }> = [];
    let refreshed = 0;
    let failed = 0;
    let deliveredCount = 0;
    let returnedCount = 0;
    let shippedCount = 0;
    let conversationEventsCreated = 0;
    let conversationEventsUpdated = 0;
    let conversationEventsUnchanged = 0;
    let conversationEventsUnlinked = 0;
    let cookieExpired = false;
    let lastError = "";

    // Gioi han toc do goi SPX: cac worker xep hang qua chuoi promise nay
    // de 2 lan goi khong bao gio bat dau cach nhau duoi MIN_START_GAP_MS.
    let lastCallStartedAt = 0;
    let throttleChain: Promise<void> = Promise.resolve();
    const throttleStart = (): Promise<void> => {
      const run = throttleChain.then(async () => {
        const waitMs = lastCallStartedAt + MIN_START_GAP_MS - Date.now();
        if (waitMs > 0) await sleep(waitMs);
        lastCallStartedAt = Date.now();
      });
      throttleChain = run.catch(() => {});
      return run;
    };

    // Worker pool: moi worker lay don tiep theo cho den khi het hoac gap
    // cookie het han / chua cau hinh (stopped) thi dung phat sinh don moi.
    // Ket qua giu dung thu tu targets (ghi theo chi so) de response khong doi.
    let nextIndex = 0;
    let stopped = false;
    const worker = async (): Promise<void> => {
      for (;;) {
        if (stopped) return;
        const idx = nextIndex++;
        if (idx >= targets.length) return;
        const o = targets[idx];
        await throttleStart();
        if (stopped) return;
        const trackingNo = String(o.carrierTrackingCode || "").trim();
        try {
          const info = await spxCookieTrackOrder(trackingNo);
          const eventCount = Array.isArray(info.events) ? info.events.length : 0;
          // Trang thai don theo SPX — chi doi khi don con dang van chuyen.
          const newStatus = resolveSpxOrderStatus(info, String(o.status));
          const statusChanged =
            newStatus && newStatus !== String(o.status) ? newStatus : null;
          if (statusChanged === "DELIVERED") deliveredCount += 1;
          if (statusChanged === "RETURNED") returnedCount += 1;
          if (statusChanged === "SHIPPED") shippedCount += 1;
          const updateData: Record<string, unknown> = {};
          if (info.statusText) updateData.spxStatusText = info.statusText;
          if (statusChanged) updateData.status = statusChanged;
          if (Object.keys(updateData).length > 0) {
            pendingUpdates.push({ id: o.id, data: updateData });
          }
          // Fallback hien thi trong hoi thoai: Meta co the khong tra
          // noi dung tin template SPX, nen tao su kien he thong tu moc
          // SPX that. Ham tu chong trung theo ma van don + loai moc va
          // chi gan khi lien ket khach/kenh chac chan.
          let conversationEvents;
          try {
            conversationEvents = await syncSpxConversationEvents(prisma, {
              trackingCode: trackingNo,
              info,
              order: o,
            });
          } catch (eventErr: any) {
            // Loi ghi su kien khong duoc lam hong refresh trang thai don;
            // lan refresh sau se thu lai nho id xac dinh.
            console.error(
              "[cron spx-tracking-refresh] ghi su kien hoi thoai loi:",
              o.code,
              eventErr
            );
            conversationEvents = {
              linked: false,
              created: 0,
              updated: 0,
              unchanged: 0,
              kinds: [],
              reason: "event_sync_error",
            };
          }
          conversationEventsCreated += conversationEvents.created;
          conversationEventsUpdated += conversationEvents.updated;
          conversationEventsUnchanged += conversationEvents.unchanged;
          if (!conversationEvents.linked && conversationEvents.kinds.length === 0) {
            // Chi dem unlinked khi that su co moc can hien; don chua lay
            // hang (chua co moc) khong phai loi lien ket.
            if (
              conversationEvents.reason === "unlinked_or_ambiguous" ||
              conversationEvents.reason === "event_sync_error"
            ) {
              conversationEventsUnlinked += 1;
            }
          }
          refreshed += 1;
          fetchedResults[idx] = {
            code: o.code,
            ok: true,
            statusText: info.statusText || null,
            eventCount,
            statusChangedTo: statusChanged,
            conversationEvents: {
              linked: conversationEvents.linked,
              created: conversationEvents.created,
              updated: conversationEvents.updated,
              unchanged: conversationEvents.unchanged,
              kinds: conversationEvents.kinds,
              reason: conversationEvents.reason,
            },
          };
        } catch (err: any) {
          failed += 1;
          const msg = String(err?.message || err);
          lastError = msg;
          if (err instanceof SpxCookieSessionExpiredError) {
            cookieExpired = true;
            fetchedResults[idx] = { code: o.code, ok: false, error: msg };
            // Cookie da het han — goi tiep chi toan loi, dung ngay.
            stopped = true;
            return;
          }
          if (err instanceof SpxCookieNotConfiguredError) {
            fetchedResults[idx] = { code: o.code, ok: false, error: msg };
            stopped = true;
            return;
          }
          fetchedResults[idx] = { code: o.code, ok: false, error: msg };
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () => worker())
    );
    // Backfill ca da chung minh 06/12: hoi thoai Nguyen Thi Nhan co 2
    // tin template SPX generic, nhung don khong nam trong app nen vong
    // lap don o tren khong the gan. Chi chay khi SPX con tra moc giao
    // thanh cong khop tin generic trong 30 phut (kiem tra trong ham);
    // id su kien xac dinh nen refresh sau khong nhan ban.
    let legacyConversationEvents: any = null;
    if (!stopped) {
      try {
        const legacyInfo = await spxCookieTrackOrder("SPXVN06085331831C");
        legacyConversationEvents = await syncSpxConversationEvents(prisma, {
          trackingCode: "SPXVN06085331831C",
          info: legacyInfo,
          conversationId:
            "fb_conv_1268198526371807_41484171591169776",
          requireGenericNearDelivered: true,
        });
        conversationEventsCreated += legacyConversationEvents.created;
        conversationEventsUpdated += legacyConversationEvents.updated;
        conversationEventsUnchanged += legacyConversationEvents.unchanged;
      } catch (legacyErr: any) {
        console.error(
          "[cron spx-tracking-refresh] backfill su kien legacy loi:",
          legacyErr
        );
        legacyConversationEvents = {
          linked: false,
          created: 0,
          updated: 0,
          unchanged: 0,
          kinds: [],
          reason: "legacy_event_sync_error",
        };
        if (legacyErr instanceof SpxCookieSessionExpiredError) {
          cookieExpired = true;
          lastError = String(legacyErr?.message || legacyErr);
        }
      }
    }

    // Don nao chua kip chay khi gap cookie het han thi khong co ket qua
    // (giong ban cu: break khoi vong lap, don sau khong xuat hien).
    const results = fetchedResults.filter(
      (r): r is NonNullable<typeof r> => Boolean(r)
    );

    // Ghi DB 1 lan o cuoi (1 transaction) — cac don da fetch xong, chi
    // con ghi nhanh vao Neon thay vi giu ket noi trong luc doi SPX.
    if (pendingUpdates.length > 0) {
      try {
        await prisma.$transaction(
          pendingUpdates.map((u) =>
            prisma.order.update({ where: { id: u.id }, data: u.data as any })
          ),
          { maxWait: 15000, timeout: 60000 }
        );
      } catch (e: any) {
        console.error("[cron spx-tracking-refresh] ghi batch loi:", e);
        if (!lastError) lastError = String(e?.message || e);
        // Lan chay sau se fetch lai va ghi bu (mapping theo SPX la luy thua).
      }
    }

    // Ghi vet vao AppConfig (dung truc tiep prisma.appConfig.upsert).
    try {
      const setCfg = (key: string, value: string) =>
        prisma.appConfig.upsert({
          where: { key },
          create: { key, value },
          update: { value },
        });
      await setCfg("spx_tracking_last_refresh_at", new Date(now).toISOString());
      await setCfg(
        "spx_tracking_last_refresh_result",
        JSON.stringify({
          total: targets.length,
          refreshed,
          failed,
          deliveredCount,
          returnedCount,
          shippedCount,
          conversationEventsCreated,
          conversationEventsUpdated,
          conversationEventsUnchanged,
          conversationEventsUnlinked,
          cookieExpired,
        })
      );
      await setCfg("spx_tracking_last_error", cookieExpired || failed > 0 ? lastError : "");
    } catch (e) {
      console.warn("[cron spx-tracking-refresh] khong ghi duoc AppConfig:", e);
    }

    return NextResponse.json({
      ok: true,
      checkedAt: new Date(now).toISOString(),
      total: targets.length,
      refreshed,
      failed,
      deliveredCount,
      returnedCount,
      shippedCount,
      conversationEventsCreated,
      conversationEventsUpdated,
      conversationEventsUnchanged,
      conversationEventsUnlinked,
      legacyConversationEvents,
      cookieExpired,
      error: lastError || null,
      results,
    });
  } catch (err: any) {
    console.error("[cron spx-tracking-refresh] loi:", err);
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}

