import { NextRequest, NextResponse } from "next/server";
import { refreshSpxTracking } from "@/lib/spxTrackingRefresh";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/spx-tracking-refresh
 * Lam moi toan bo don SPX chua huy + backfill legacy. Nhịp 5 phut dung
 * refreshSpxTrackingIfDue trong endpoint reconcile de chi quet don dang
 * cho lay/dang giao, co throttle va lease rieng.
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
      "[cron spx-tracking-refresh] CRON_SECRET chua cau hinh — chap nhan request, nen dat CRON_SECRET tren Vercel."
    );
  }

  try {
    const result = await refreshSpxTracking({ includeLegacy: true });
    return NextResponse.json({ ok: true, ...result });
  } catch (err: any) {
    console.error("[cron spx-tracking-refresh] loi:", err);
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}
