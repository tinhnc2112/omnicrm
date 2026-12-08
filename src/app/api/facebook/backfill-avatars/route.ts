import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";

// GET: statistics only, via count queries (no full-table loads).
export async function GET() {
  const prisma = getPrisma();
  const realAvatar = {
    OR: [
      { avatar: { contains: "graph.facebook.com" } },
      { avatar: { contains: "fbcdn.net" } },
      { avatar: { contains: "scontent" } },
    ],
    NOT: { avatar: { contains: "ui-avatars.com" } },
  };
  const [totalCustomers, withFbGlobalUid, withRealAvatar, needBackfill, totalOrders] =
    await Promise.all([
      prisma.customer.count(),
      prisma.customer.count({ where: { fbGlobalUid: { not: null } } }),
      prisma.customer.count({ where: realAvatar }),
      prisma.customer.count({
        where: { fbGlobalUid: { not: null }, NOT: realAvatar },
      }),
      prisma.order.count(),
    ]);
  return NextResponse.json({
    ok: true,
    totalCustomers,
    withFbGlobalUid,
    withRealAvatar,
    needBackfill,
    totalOrders,
    // Order avatars are derived from the customer row at read time, so
    // there is no separate per-order avatar left to backfill.
    ordersNeedAvatar: 0,
  });
}

// POST: disabled since 02/12 — graph picture URLs only return the grey
// default silhouette; letter avatars stay.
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
