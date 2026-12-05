import { NextRequest, NextResponse } from "next/server";

import { backfillConversationsPage } from "@/lib/realConversationsStore";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/backfill-conversations?cursor=<opaque>
 *
 * Backfill hoi thoai Messenger 5 ngay gan nhat (moi nhat truoc): keo cac
 * hoi thoai roi khoi top-5 poll ve DB, dung lai khi gap hoi thoai cu hon
 * 5 ngay. Hop nhat bang mergeRawConversation giong het poll nen hook tu
 * tao don chay binh thuong (hook tu chan tin cu hon 48 gio, khong sinh
 * don tu tin lich su cu).
 *
 * Moi lan goi chi xu ly 1 trang/Trang (25 hoi thoai) trong ~40 giay roi
 * tra ve cursor de lan goi sau tiep tuc; goi lap lai toi khi done=true.
 *
 * Xac thuc: giong endpoint reconcile (CRON_SECRET / Vercel Cron; neu
 * chua dat CRON_SECRET thi chap nhan va ghi canh bao).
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
      "[cron backfill-conversations] CRON_SECRET chua cau hinh — chap nhan request, nen dat CRON_SECRET tren Vercel."
    );
  }

  try {
    const cursor = req.nextUrl.searchParams.get("cursor");
    const result = await backfillConversationsPage(cursor || null);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[cron backfill-conversations] loi:", err);
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}
