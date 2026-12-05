import { NextRequest, NextResponse } from "next/server";
import { reconcileMissingAutoOrders } from "@/lib/autoOrderFromPhone";
import { fastSyncLatestConversations } from "@/lib/realConversationsStore";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/reconcile-auto-orders
 *
 * Quet lai tin khach 48h qua co SDT ma chua co don mo -> tao don bu
 * (luoi an toan cho tu tao don). Goi boi Vercel Cron (hang ngay, xem
 * vercel.json) va co the goi tay de kiem tra.
 *
 * Tu 05/12 (vu Dieu Tram): truoc khi quet bu, chay dong bo hoi thoai
 * theo moc thoi gian (fastSyncLatestConversations) de keo tin moi tu
 * Graph ve kho — vi dong bo tu dong o route conversations chi chay khi
 * frontend mo app (poll), nen neu anh khong mo app thi tin moi khong
 * ve kho du webhook day thang co chay. Cron nay chay phia server nen
 * khong phu thuoc viec anh mo app; dong bo xong moi quet bu tao don.
 * Dong bo loi thi van quet bu tren du lieu hien co (khong hong cron).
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
    // Dong bo tin moi tu Graph truoc (luoi an toan phia server, xem ghi
    // chu o tren): keo moi hoi thoai co tin moi ke tu lan truoc ve kho.
    // Loi dong bo thi van quet bu tren du lieu hien co.
    try {
      await fastSyncLatestConversations();
    } catch (syncErr) {
      console.warn("[cron reconcile-auto-orders] dong bo truoc khi quet loi:", syncErr);
    }
    const result = await reconcileMissingAutoOrders();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[cron reconcile-auto-orders] loi:", err);
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}
