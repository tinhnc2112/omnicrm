import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cronAuth";
import { AUTO_SYNC_ENABLED } from "@/lib/autoSyncConfig";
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
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  if (!AUTO_SYNC_ENABLED) {
    return NextResponse.json({ ok: true, skipped: true, reason: "auto_sync_disabled" });
  }
  try {
    const result = await refreshSpxTracking({ includeLegacy: true });
    return NextResponse.json({ ok: true, ...result });
  } catch (err: any) {
    console.error("[cron spx-tracking-refresh] loi:", err);
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}
