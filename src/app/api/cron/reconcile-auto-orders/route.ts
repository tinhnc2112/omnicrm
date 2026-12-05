import { NextRequest, NextResponse } from "next/server";
import { reconcileMissingAutoOrders } from "@/lib/autoOrderFromPhone";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/reconcile-auto-orders
 *
 * Quet lai tin khach 24h qua co SDT ma chua co don mo -> tao don bu
 * (luoi an toan cho tu tao don). Goi boi Vercel Cron (hang ngay, xem
 * vercel.json) va co the goi tay de kiem tra.
 *
 * Xac thuc: neu dat CRON_SECRET tren Vercel thi request phai co
 * Authorization: Bearer <CRON_SECRET> hoac user-agent cua Vercel Cron;
 * neu chua dat CRON_SECRET thi chap nhan va ghi canh bao (uu tien do
 * tin cay — endpoint chi tao don ma hook dang le da tao).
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
      "[cron reconcile-auto-orders] CRON_SECRET chua cau hinh — chap nhan request, nen dat CRON_SECRET tren Vercel."
    );
  }
  try {
    const result = await reconcileMissingAutoOrders();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[cron reconcile-auto-orders] loi:", err);
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}
