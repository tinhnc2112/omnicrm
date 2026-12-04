import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { getOrders } from "@/lib/dataStorage";

// Anh that: URL graph picture (tu fbGlobalUid) hoac anh CDN truc tiep
// (fbcdn/scontent). Anh chu cai tam (ui-avatars) khong phai anh that.
function isRealAvatar(url?: string): boolean {
  return (
    !!url &&
    (url.includes("graph.facebook.com") ||
      url.includes("fbcdn.net") ||
      url.includes("scontent")) &&
    !url.includes("ui-avatars.com")
  );
}

// GET: chi thong ke, khong doi du lieu.
export async function GET() {
  const prisma = getPrisma();
  const customers = await prisma.customer.findMany({
    select: { id: true, avatar: true, fbGlobalUid: true },
  });
  const withUid = customers.filter((c) => c.fbGlobalUid);
  const withReal = customers.filter((c) => isRealAvatar(c.avatar));
  const needBackfill = withUid.filter((c) => !isRealAvatar(c.avatar));
  const orders = await getOrders();
  const custById = new Map(customers.map((c) => [c.id, c]));
  const ordersNeed = orders.filter((o: any) => {
    const cust = custById.get(o.customerId);
    return cust && isRealAvatar(cust.avatar) && !isRealAvatar(o.customerAvatar);
  });
  return NextResponse.json({
    ok: true,
    totalCustomers: customers.length,
    withFbGlobalUid: withUid.length,
    withRealAvatar: withReal.length,
    needBackfill: needBackfill.length,
    totalOrders: orders.length,
    ordersNeedAvatar: ordersNeed.length,
  });
}

// POST: DA VO HIEU HOA 02/12 — khong gan avatar graph picture nua.
// Ly do: GET khong token toi graph picture URL chi tra bong xam mac dinh
// (da kiem chung bang Chrome dang nhap Facebook cua anh: ca don 0011
// lan hoi thoai Hien Nga deu bong xam), xau hon ca chu cai. Avatar giu
// anh chu cai ui-avatars; fbGlobalUid van giu trong kho de dung sau nay.
export async function POST() {
  return NextResponse.json({
    ok: false,
    error:
      "Backfill avatar graph da tat 02/12: graph picture URL chi tra bong xam mac dinh, avatar giu chu cai ui-avatars.",
    customersUpdated: 0,
    convsUpdated: 0,
    ordersUpdated: 0,
  });
}
