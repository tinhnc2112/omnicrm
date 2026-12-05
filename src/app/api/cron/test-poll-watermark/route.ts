import { NextRequest, NextResponse } from "next/server";

import { fastSyncLatestConversations } from "@/lib/realConversationsStore";
import { getPrisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * TAM THOI (05/12) — endpoint kiem thu poll watermark, XOA SAU KHI KIEM
 * CHUNG XONG. Goi fastSyncLatestConversations() (dong bo theo moc thoi
 * gian) va tra ve so hoi thoai da xu ly + moc hien tai moi Trang.
 * Xac thuc: giong cac endpoint cron khac (CRON_SECRET / Vercel Cron).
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
      "[cron test-poll-watermark] CRON_SECRET chua cau hinh — chap nhan request, nen dat CRON_SECRET tren Vercel."
    );
  }

  try {
    const merged = await fastSyncLatestConversations();
    const prisma = getPrisma();
    const rows = await prisma.appConfig.findMany({
      where: { key: { startsWith: "fb_poll_watermark_" } },
    });
    const watermarks: Record<string, string> = {};
    for (const r of rows) watermarks[r.key] = r.value;
    return NextResponse.json({ ok: true, merged, watermarks });
  } catch (err) {
    console.error("[cron test-poll-watermark] loi:", err);
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}
