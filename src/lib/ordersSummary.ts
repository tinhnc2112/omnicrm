// Server-side order summary for dashboard/reports: Prisma
// aggregate/groupBy + a narrow recent-orders select, instead of
// loading every order through GET /api/orders.
import { getPrisma } from "./prisma";
import {
  dashboardMetricsFromStatusGroups,
  reconciliationFromAggregates,
  type DashboardMetrics,
  type ReconciliationSummary,
} from "./reportMetrics";

export interface OrdersSummaryData {
  total: number;
  countsByStatus: Record<string, number>;
  summary: {
    orderCount: number;
    subtotal: number;
    shippingFee: number;
    discount: number;
    surcharge: number;
    transferAmount: number;
    totalAmount: number;
    codAmount: number;
    itemQuantity: number;
  };
  dashboard: DashboardMetrics;
  reconciliation: ReconciliationSummary;
  recentOrders: Array<{
    id: string;
    code: string;
    orderCode: string;
    customerId: string;
    customerName: string;
    customerPhone: string;
    customerAvatar: string;
    status: string;
    codAmount: number;
    totalAmount: number;
    createdAt: string;
  }>;
}

function num(v: unknown): number {
  if (v === null || v === undefined) return 0;
  if (typeof v === "object" && "toNumber" in (v as Record<string, unknown>)) {
    const fn = (v as { toNumber?: unknown }).toNumber;
    if (typeof fn === "function") return (fn as () => number).call(v);
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export async function getOrdersSummary(
  where: Record<string, unknown>,
  recentLimit = 8
): Promise<OrdersSummaryData> {
  const prisma = getPrisma();
  const safeRecent = Math.max(0, Math.min(20, Math.floor(recentLimit) || 0));
  // Reconciliation scope: COD + DELIVERED/PAID (isCodCollectable).
  // Split by reconciled and carrierFee presence so the per-order fee
  // fallback (carrierFee ?? shippingFee) stays exact in aggregates.
  const reconBase = {
    ...where,
    paymentMethod: "COD",
    status: { in: ["DELIVERED", "PAID"] },
  };
  const reconQuery = (reconciled: boolean, hasCarrierFee: boolean) =>
    prisma.order.aggregate({
      where: {
        ...reconBase,
        reconciled,
        carrierFee: hasCarrierFee ? { not: null } : null,
      } as any,
      _count: { _all: true },
      _sum: hasCarrierFee
        ? { codAmount: true, carrierFee: true }
        : { codAmount: true, shippingFee: true },
    });

  const [
    statusGroups,
    aggregate,
    itemAggregate,
    recentRows,
    reconPendingCarrier,
    reconPendingQuoted,
    reconDoneCarrier,
    reconDoneQuoted,
  ] = await Promise.all([
    prisma.order.groupBy({
      by: ["status"],
      where: where as any,
      _count: { _all: true },
      _sum: { totalAmount: true, codAmount: true },
    }),
    prisma.order.aggregate({
      where: where as any,
      _count: { _all: true },
      _sum: {
        subtotal: true,
        shippingFee: true,
        discount: true,
        surcharge: true,
        transferAmount: true,
        totalAmount: true,
        codAmount: true,
      },
    }),
    prisma.orderItem.aggregate({
      where: { order: where as any },
      _sum: { quantity: true },
    }),
    safeRecent > 0
      ? prisma.order.findMany({
          where: where as any,
          select: {
            id: true,
            code: true,
            customerId: true,
            customerName: true,
            customerPhone: true,
            status: true,
            codAmount: true,
            totalAmount: true,
            createdAt: true,
            customer: { select: { avatar: true } },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: safeRecent,
        })
      : Promise.resolve([]),
    reconQuery(false, true),
    reconQuery(false, false),
    reconQuery(true, true),
    reconQuery(true, false),
  ]);

  const countsByStatus: Record<string, number> = {};
  const groups = (statusGroups as any[]).map((g) => {
    countsByStatus[g.status] = g._count?._all ?? 0;
    return {
      status: g.status,
      count: g._count?._all ?? 0,
      totalAmount: num(g._sum?.totalAmount),
      codAmount: num(g._sum?.codAmount),
    };
  });
  const sums = (aggregate as any)._sum || {};
  const total = (aggregate as any)._count?._all ?? 0;
  const reconRow = (row: any, reconciled: boolean, hasCarrierFee: boolean) => ({
    reconciled,
    count: row?._count?._all ?? 0,
    codAmount: num(row?._sum?.codAmount),
    fee: num(hasCarrierFee ? row?._sum?.carrierFee : row?._sum?.shippingFee),
  });

  return {
    total,
    countsByStatus,
    summary: {
      orderCount: total,
      subtotal: num(sums.subtotal),
      shippingFee: num(sums.shippingFee),
      discount: num(sums.discount),
      surcharge: num(sums.surcharge),
      transferAmount: num(sums.transferAmount),
      totalAmount: num(sums.totalAmount),
      codAmount: num(sums.codAmount),
      itemQuantity: (itemAggregate as any)._sum?.quantity ?? 0,
    },
    dashboard: dashboardMetricsFromStatusGroups(groups),
    reconciliation: reconciliationFromAggregates([
      reconRow(reconPendingCarrier, false, true),
      reconRow(reconPendingQuoted, false, false),
      reconRow(reconDoneCarrier, true, true),
      reconRow(reconDoneQuoted, true, false),
    ]),
    recentOrders: (recentRows as any[]).map((o) => ({
      id: o.id,
      code: o.code,
      orderCode: o.code,
      customerId: o.customerId,
      customerName: o.customerName,
      customerPhone: o.customerPhone,
      customerAvatar: o.customer?.avatar || "",
      status: o.status,
      codAmount: num(o.codAmount),
      totalAmount: num(o.totalAmount),
      createdAt: new Date(o.createdAt).toISOString(),
    })),
  };
}
