import { NextRequest, NextResponse } from "next/server";

import { getPrisma } from "@/lib/prisma";
import {
  spxCookieTrackOrder,
  SpxCookieNotConfiguredError,
  SpxCookieSessionExpiredError,
} from "@/lib/spxCookieClient";
import { resolveSpxTerminalStatus } from "@/lib/spxOrderStatus";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/spx-tracking-refresh
 *
 * Lam moi hanh trinh SPX hang ngay cho TAT CA don SPX co ma van don (tru don
 * da huy) — de cot Hanh trinh tu cap nhat ma khong can anh mo trang Don hang.
 *
 * - Cap nhat spxStatusText (chu trang thai / moc moi nhat) da luu, giong
 *   route /api/spx action "track".
 * - TRANG THAI DON DI THEO SPX (doi tu 06/12/2026 theo y anh): SPX bao giao
 *   thanh cong (delivered_time) thi don chuyen sang DELIVERED; SPX bao hoan
 *   (returned_time) thi don chuyen sang RETURNED. Chi doi khi don con dang
 *   van chuyen (WAITING_SHIPPER / SHIPPED) — xem resolveSpxTerminalStatus
 *   trong src/lib/spxOrderStatus.ts. KHONG tao/huy van don.
 * - Goi tuan tu, cach nhau 1 giay, toi da 100 don/lan — tong don SPX hien
 *   chi ~30 nen 1 lan chay phu het; gap cookie het han thi DUNG NGAY (khong
 *   goi tiep cac don con lai) va ghi loi vao AppConfig de giao dien biet.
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
const GAP_MS = 1000;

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

    const results: Array<{
      code: string;
      ok: boolean;
      statusText?: string | null;
      eventCount?: number;
      statusChangedTo?: string | null;
      error?: string;
    }> = [];
    let refreshed = 0;
    let failed = 0;
    let deliveredCount = 0;
    let returnedCount = 0;
    let cookieExpired = false;
    let lastError = "";

    for (const o of targets) {
      const trackingNo = String(o.carrierTrackingCode || "").trim();
      try {
        const info = await spxCookieTrackOrder(trackingNo);
        const eventCount = Array.isArray(info.events) ? info.events.length : 0;
        // Trang thai cuoi tu SPX — chi doi khi don con dang van chuyen.
        const newStatus = resolveSpxTerminalStatus(info, String(o.status));
        const statusChanged =
          newStatus && newStatus !== String(o.status) ? newStatus : null;
        if (statusChanged === "DELIVERED") deliveredCount += 1;
        if (statusChanged === "RETURNED") returnedCount += 1;
        const updateData: Record<string, unknown> = {};
        if (info.statusText) updateData.spxStatusText = info.statusText;
        if (statusChanged) updateData.status = statusChanged;
        if (Object.keys(updateData).length > 0) {
          await prisma.order.update({
            where: { id: o.id },
            data: updateData as any,
          });
        }
        refreshed += 1;
        results.push({
          code: o.code,
          ok: true,
          statusText: info.statusText || null,
          eventCount,
          statusChangedTo: statusChanged,
        });
      } catch (err: any) {
        failed += 1;
        const msg = String(err?.message || err);
        lastError = msg;
        if (err instanceof SpxCookieSessionExpiredError) {
          cookieExpired = true;
          results.push({ code: o.code, ok: false, error: msg });
          // Cookie da het han — goi tiep chi toan loi, dung ngay.
          break;
        }
        if (err instanceof SpxCookieNotConfiguredError) {
          results.push({ code: o.code, ok: false, error: msg });
          break;
        }
        results.push({ code: o.code, ok: false, error: msg });
      }
      await sleep(GAP_MS);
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
      cookieExpired,
      error: lastError || null,
      results,
    });
  } catch (err: any) {
    console.error("[cron spx-tracking-refresh] loi:", err);
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}
