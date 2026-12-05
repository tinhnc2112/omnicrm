import { NextRequest, NextResponse } from "next/server";

import { getPrisma } from "@/lib/prisma";
import {
  spxCookieCheckSession,
  spxCookieTrackOrder,
  SpxCookieNotConfiguredError,
  SpxCookieSessionExpiredError,
} from "@/lib/spxCookieClient";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/spx-tracking-health
 *
 * Chan doan CHI DOC + 1 phep thu tra hanh trinh that (khong tao/huy van don,
 * khong doi trang thai don): vi sao cot Hanh trinh cua cac don SPX hom qua
 * khong cap nhat du DVVC da lay hang.
 *
 * Tra ve:
 *  - session: cookie SPX con song khong (spxCookieCheckSession — 1 lan goi
 *    list_all_order, page_size 1).
 *  - orders: tat ca don SPX co ma van don (ma don, trang thai, spxStatusText
 *    da luu, lan cap nhat cuoi) — KHONG tra ma van don.
 *  - trackTest: tra hanh trinh THAT 1 don (don SPX cu nhat cua hom qua, neu
 *    co) qua get_order_info: so moc, moc moi nhat + gio, co pickupTime
 *    khong, statusText moi; neu tra duoc thi cap nhat spxStatusText da luu
 *    cua don do (giong route /api/spx action "track") — day la lam moi
 *    milestone da luu, khong doi trang thai don.
 *  - conclusion: SPX_COOKIE_EXPIRED | SPX_HAS_PICKUP | SPX_NO_NEW_MILESTONE
 *    | TRACK_ERROR | NO_SPX_ORDERS.
 *
 * LUU Y GIO: cot timestamp trong DB la timestamp KHONG timezone, luu gio
 * local +07 nhung Prisma tra ra dang Z — nen ngay VN cua 1 moc = ngay UTC
 * cua gia tri ISO tra ve; tuoi that cua moc = (gio tra ve) - 7h. Ham
 * vnDateString() va toRealInstant() xu ly dung quy uoc nay. Gio moc SPX
 * (actual_time) cung la "gio treo tuong" VN nen ap dung cung cach tru 7h.
 *
 * Xac thuc: giong cac cron khac — neu dat CRON_SECRET thi request phai co
 * Authorization: Bearer <CRON_SECRET> hoac user-agent Vercel-Cron; neu
 * chua dat thi chap nhan + ghi canh bao (endpoint chi doc + 1 lan tra
 * hanh trinh, khong tao/huy van don).
 */

const IN_TRANSIT_STATUSES = ["WAITING_SHIPPER", "SHIPPED", "DELIVERED"];

/** Ngay VN (YYYY-MM-DD) cach hom nay offsetDays ngay, theo gio +07. */
function vnDateString(offsetDays: number): string {
  const d = new Date(Date.now() + 7 * 3600 * 1000 + offsetDays * 24 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

/** Chuyen 1 moc DB/SPX (gio treo tuong VN doc dang Z) ve instant that (UTC). */
function toRealInstant(isoOrDate: string | Date | null | undefined): number | null {
  if (!isoOrDate) return null;
  const ms = new Date(isoOrDate).getTime();
  if (isNaN(ms)) return null;
  return ms - 7 * 3600 * 1000;
}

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
      "[cron spx-tracking-health] CRON_SECRET chua cau hinh — chap nhan request, nen dat CRON_SECRET tren Vercel."
    );
  }

  const now = Date.now();
  const yesterdayVN = vnDateString(-1);
  const prisma = getPrisma();

  try {
    // 1) Tat ca don co ma van don, loc SPX o phia JS (tranh rac roi kieu enum).
    const withTracking = await prisma.order.findMany({
      where: { carrierTrackingCode: { not: null } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        code: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        carrierProvider: true,
        carrierTrackingCode: true,
        spxStatus: true,
        spxStatusText: true,
      },
    });

    const spxOrders = withTracking.filter(
      (o) =>
        String(o.carrierProvider || "") === "SPX" ||
        String(o.carrierTrackingCode || "")
          .trim()
          .toUpperCase()
          .startsWith("SPX")
    );

    const orders = spxOrders.map((o) => {
      const createdDateVN = o.createdAt.toISOString().slice(0, 10);
      const realUpdated = toRealInstant(o.updatedAt);
      return {
        code: o.code,
        status: String(o.status),
        createdAt: o.createdAt.toISOString(),
        createdDateVN,
        isYesterday: createdDateVN === yesterdayVN,
        isInTransit: IN_TRANSIT_STATUSES.includes(String(o.status)),
        spxStatus: o.spxStatus,
        spxStatusText: o.spxStatusText,
        // Gio ke tu lan cap nhat spxStatusText cuoi (theo gio that, da tru 7h).
        staleHours:
          realUpdated === null ? null : Math.round(((now - realUpdated) / 3600000) * 10) / 10,
      };
    });

    const yesterdayOrders = orders.filter((o) => o.isYesterday);
    const inTransitOrders = orders.filter((o) => o.isInTransit);

    // 2) Kiem tra phien cookie SPX (1 lan goi list_all_order).
    const session = await spxCookieCheckSession();
    const cookieConfigured = (process.env.SPX_COOKIE || "").trim().length > 0;

    // 3) Phep thu tra hanh trinh that: don SPX cu nhat cua hom qua, neu khong
    // co thi don dang van chuyen cu nhat, neu khong co thi don SPX dau tien.
    const testTarget =
      spxOrders.find((o) => o.createdAt.toISOString().slice(0, 10) === yesterdayVN) ||
      spxOrders.find((o) => IN_TRANSIT_STATUSES.includes(String(o.status))) ||
      spxOrders[0] ||
      null;

    let trackTest: Record<string, unknown> | null = null;
    let conclusion = "NO_SPX_ORDERS";

    if (testTarget) {
      const trackingNo = String(testTarget.carrierTrackingCode || "").trim();
      try {
        const info = await spxCookieTrackOrder(trackingNo);
        const events = Array.isArray(info.events) ? info.events : [];
        // Moc moi nhat theo gio that (SPX tra records moi nhat truoc, nhung
        // van chon max theo timeUnix cho chac).
        let latest: { desc: string; time: string; timeUnix?: number } | null = null;
        for (const e of events) {
          let t = 0;
          if (typeof e.timeUnix === "number" && e.timeUnix) {
            t = e.timeUnix;
          } else {
            const real = toRealInstant(e.time || "");
            if (real !== null) t = Math.floor(real / 1000);
          }
          if (!latest || t > (latest.timeUnix || 0)) {
            latest = {
              desc: String(e.status || e.description || ""),
              time: String(e.time || ""),
              timeUnix: t,
            };
          }
        }
        const latestReal = latest && latest.time ? toRealInstant(latest.time) : null;
        const latestAgeHours =
          latestReal === null ? null : Math.round(((now - latestReal) / 3600000) * 10) / 10;
        const pickupReal = info.pickupTime ? info.pickupTime * 1000 : null;
        const deliveredReal = info.deliveredTime ? info.deliveredTime * 1000 : null;

        // Lam moi spxStatusText da luu cua don nay (giong route /api/spx
        // action "track"): chi cap nhat chu trang thai + moc cap nhat.
        let storedUpdated = false;
        let storedSpxStatusText: string | null = testTarget.spxStatusText;
        if (info.statusText) {
          await prisma.order.update({
            where: { id: testTarget.id },
            data: { spxStatusText: info.statusText },
          });
          storedUpdated = true;
          storedSpxStatusText = info.statusText;
        }

        trackTest = {
          orderCode: testTarget.code,
          ok: true,
          eventCount: events.length,
          latestDesc: latest ? latest.desc : null,
          latestTime: latest ? latest.time : null,
          latestAgeHours,
          pickupTime: pickupReal ? new Date(pickupReal).toISOString() : null,
          deliveredTime: deliveredReal ? new Date(deliveredReal).toISOString() : null,
          statusText: info.statusText || null,
          storedUpdated,
          storedSpxStatusText,
        };

        if (pickupReal) {
          conclusion = "SPX_HAS_PICKUP";
        } else if (latestAgeHours !== null && latestAgeHours > 24) {
          conclusion = "SPX_NO_NEW_MILESTONE";
        } else if (events.length === 0) {
          conclusion = "SPX_NO_NEW_MILESTONE";
        } else {
          conclusion = "SPX_HAS_PICKUP";
        }
      } catch (err: any) {
        const code =
          err instanceof SpxCookieSessionExpiredError
            ? "SPX_COOKIE_EXPIRED"
            : err instanceof SpxCookieNotConfiguredError
              ? "SPX_COOKIE_NOT_CONFIGURED"
              : "TRACK_ERROR";
        trackTest = {
          orderCode: testTarget.code,
          ok: false,
          code,
          error: String(err?.message || err),
        };
        conclusion = code === "SPX_COOKIE_EXPIRED" ? "SPX_COOKIE_EXPIRED" : "TRACK_ERROR";
      }
    }

    // Neu phien da het han thi ket luan la cookie, du trackTest co noi gi.
    if (!session.ok && /hết hạn|het han|10010|401|403/i.test(session.detail)) {
      conclusion = "SPX_COOKIE_EXPIRED";
    }

    // Ghi vet ket qua vao AppConfig de UI/health-check doc duoc (khong secret).
    // Dung truc tiep prisma.appConfig.upsert (webhookConfig.ts khong export
    // ham setAppConfigValue — chi co ham noi bo setAppConfig).
    try {
      const setCfg = (key: string, value: string) =>
        prisma.appConfig.upsert({
          where: { key },
          create: { key, value },
          update: { value },
        });
      await setCfg("spx_tracking_last_check_at", new Date(now).toISOString());
      await setCfg(
        "spx_tracking_last_error",
        conclusion === "SPX_COOKIE_EXPIRED" || conclusion === "TRACK_ERROR"
          ? String((trackTest as any)?.error || session.detail || conclusion)
          : ""
      );
      await setCfg("spx_tracking_last_conclusion", conclusion);
    } catch (e) {
      console.warn("[cron spx-tracking-health] khong ghi duoc AppConfig:", e);
    }

    return NextResponse.json({
      ok: true,
      checkedAt: new Date(now).toISOString(),
      yesterdayVN,
      cookieConfigured,
      session,
      spxOrderCount: spxOrders.length,
      yesterdayCount: yesterdayOrders.length,
      inTransitCount: inTransitOrders.length,
      orders,
      trackTest,
      conclusion,
    });
  } catch (err: any) {
    console.error("[cron spx-tracking-health] loi:", err);
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}
