// Pure dashboard / reconciliation metrics.
//
// Definitions (kept explicit so the UI labels can match them):
// - Recognised revenue: orders actually delivered or paid
//   (DELIVERED / PAID). Cancelled, returned and still-in-flight orders
//   are NOT revenue; their value is reported separately as pipeline.
// - Success rate: delivered-or-paid over orders that reached a final
//   outcome (delivered/paid/returned/cancelled). In-flight orders are
//   excluded from the denominator; no final orders -> null (not 100%).
// - Return rate: returned over orders that were shipped out and reached
//   delivered/paid/returned. Cancelled-before-shipping is excluded.
// - COD reconciliation scope: paymentMethod COD and status
//   DELIVERED/PAID only. Pending/done/fee figures all use that same
//   scope so differences between cards are meaningful.

export interface MetricOrder {
  status: string;
  paymentMethod?: string;
  totalAmount?: number | null;
  codAmount?: number | null;
  shippingFee?: number | null;
  carrierFee?: number | null;
  reconciled?: boolean | null;
}

export const REVENUE_STATUSES = new Set(["DELIVERED", "PAID"]);
export const FINAL_STATUSES = new Set(["DELIVERED", "PAID", "RETURNED", "CANCELLED"]);
export const SHIPPED_OUTCOME_STATUSES = new Set(["DELIVERED", "PAID", "RETURNED"]);
export const IN_FLIGHT_STATUSES = new Set([
  "NEW",
  "PENDING_STOCK",
  "CONFIRMED",
  "PACKING",
  "WAITING_SHIPPER",
  "SHIPPED",
  "RETURNING",
  "EXCHANGING",
  "PARTIAL_RETURN",
]);

function amount(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export interface DashboardMetrics {
  totalOrders: number;
  recognisedRevenue: number;
  revenueOrderCount: number;
  pipelineValue: number;
  deliveredOrders: number;
  returnedOrders: number;
  cancelledOrders: number;
  shippingOrders: number;
  newOrders: number;
  /** Percent with one decimal, or null when there is no denominator. */
  successRate: number | null;
  returnRate: number | null;
}

export function dashboardMetrics(orders: MetricOrder[]): DashboardMetrics {
  let recognisedRevenue = 0;
  let revenueOrderCount = 0;
  let pipelineValue = 0;
  let deliveredOrders = 0;
  let returnedOrders = 0;
  let cancelledOrders = 0;
  let shippingOrders = 0;
  let newOrders = 0;
  let finalCount = 0;
  let shippedOutcomeCount = 0;

  for (const order of orders) {
    const value = amount(order.totalAmount ?? order.codAmount);
    if (REVENUE_STATUSES.has(order.status)) {
      recognisedRevenue += value;
      revenueOrderCount += 1;
      deliveredOrders += 1;
    } else if (IN_FLIGHT_STATUSES.has(order.status)) {
      pipelineValue += value;
    }
    if (order.status === "RETURNED") returnedOrders += 1;
    if (order.status === "CANCELLED") cancelledOrders += 1;
    if (order.status === "SHIPPED" || order.status === "WAITING_SHIPPER") {
      shippingOrders += 1;
    }
    if (order.status === "NEW") newOrders += 1;
    if (FINAL_STATUSES.has(order.status)) finalCount += 1;
    if (SHIPPED_OUTCOME_STATUSES.has(order.status)) shippedOutcomeCount += 1;
  }

  const pct = (num: number, den: number): number | null =>
    den > 0 ? Math.round((num / den) * 1000) / 10 : null;

  return {
    totalOrders: orders.length,
    recognisedRevenue,
    revenueOrderCount,
    pipelineValue,
    deliveredOrders,
    returnedOrders,
    cancelledOrders,
    shippingOrders,
    newOrders,
    successRate: pct(deliveredOrders, finalCount),
    returnRate: pct(returnedOrders, shippedOutcomeCount),
  };
}

export interface StatusGroupRow {
  status: string;
  count: number;
  /** Sum of totalAmount; null/undefined falls back to codAmount sum. */
  totalAmount?: number | null;
  codAmount?: number | null;
}

/**
 * Same definitions as dashboardMetrics, but from Prisma groupBy(status)
 * rows so the summary endpoint never loads every order. Note the
 * per-order fallback `totalAmount ?? codAmount` becomes a group-level
 * fallback; totalAmount is non-nullable in the schema, so in practice
 * the group sum is always present.
 */
export function dashboardMetricsFromStatusGroups(
  groups: StatusGroupRow[]
): DashboardMetrics {
  let totalOrders = 0;
  let recognisedRevenue = 0;
  let revenueOrderCount = 0;
  let pipelineValue = 0;
  let deliveredOrders = 0;
  let returnedOrders = 0;
  let cancelledOrders = 0;
  let shippingOrders = 0;
  let newOrders = 0;
  let finalCount = 0;
  let shippedOutcomeCount = 0;
  for (const group of groups) {
    const count = amount(group.count);
    const value = amount(group.totalAmount ?? group.codAmount);
    totalOrders += count;
    if (REVENUE_STATUSES.has(group.status)) {
      recognisedRevenue += value;
      revenueOrderCount += count;
      deliveredOrders += count;
    } else if (IN_FLIGHT_STATUSES.has(group.status)) {
      pipelineValue += value;
    }
    if (group.status === "RETURNED") returnedOrders += count;
    if (group.status === "CANCELLED") cancelledOrders += count;
    if (group.status === "SHIPPED" || group.status === "WAITING_SHIPPER") {
      shippingOrders += count;
    }
    if (group.status === "NEW") newOrders += count;
    if (FINAL_STATUSES.has(group.status)) finalCount += count;
    if (SHIPPED_OUTCOME_STATUSES.has(group.status)) shippedOutcomeCount += count;
  }
  const pct = (num: number, den: number): number | null =>
    den > 0 ? Math.round((num / den) * 1000) / 10 : null;
  return {
    totalOrders,
    recognisedRevenue,
    revenueOrderCount,
    pipelineValue,
    deliveredOrders,
    returnedOrders,
    cancelledOrders,
    shippingOrders,
    newOrders,
    successRate: pct(deliveredOrders, finalCount),
    returnRate: pct(returnedOrders, shippedOutcomeCount),
  };
}

export const ORDER_STATUS_LABEL: Record<string, string> = {
  NEW: "Mới",
  PENDING_STOCK: "Chờ nhập kho",
  CONFIRMED: "Đã xác nhận",
  PACKING: "Đang đóng gói",
  WAITING_SHIPPER: "Chờ lấy hàng",
  SHIPPED: "Đã gửi hàng",
  DELIVERED: "Đã giao",
  PAID: "Đã thanh toán",
  RETURNING: "Đang hoàn",
  EXCHANGING: "Đổi hàng",
  PARTIAL_RETURN: "Hoàn một phần",
  RETURNED: "Đã hoàn",
  CANCELLED: "Đã hủy",
};

export function orderStatusLabel(status: string): string {
  return ORDER_STATUS_LABEL[status] || status;
}

export type OrderStatusTone = "success" | "shipping" | "returned" | "cancelled" | "processing";

export function orderStatusTone(status: string): OrderStatusTone {
  if (REVENUE_STATUSES.has(status)) return "success";
  if (status === "SHIPPED" || status === "WAITING_SHIPPER") return "shipping";
  if (status === "RETURNED" || status === "RETURNING" || status === "PARTIAL_RETURN") {
    return "returned";
  }
  if (status === "CANCELLED") return "cancelled";
  return "processing";
}

/** COD money that a carrier should have collected for this order. */
export function isCodCollectable(order: MetricOrder): boolean {
  return order.paymentMethod === "COD" && REVENUE_STATUSES.has(order.status);
}

export interface ReconciliationSummary {
  codPending: number;
  codDone: number;
  pendingCount: number;
  doneCount: number;
  /** Carrier fee recorded on pending orders only (same scope as codPending). */
  shipFeePending: number;
  /** Carrier fee recorded on all collectable orders in scope. */
  shipFeeTotal: number;
  /** Expected net still to receive: pending COD minus its recorded fees. */
  expectedNetPending: number;
}

export function reconciliationSummary(orders: MetricOrder[]): ReconciliationSummary {
  let codPending = 0;
  let codDone = 0;
  let pendingCount = 0;
  let doneCount = 0;
  let shipFeePending = 0;
  let shipFeeTotal = 0;

  for (const order of orders) {
    if (!isCodCollectable(order)) continue;
    // carrierFee is what the carrier charged; shippingFee is what the
    // customer was quoted. Only fall back when no carrier fee recorded.
    const fee = amount(order.carrierFee ?? order.shippingFee);
    shipFeeTotal += fee;
    if (order.reconciled) {
      codDone += amount(order.codAmount);
      doneCount += 1;
    } else {
      codPending += amount(order.codAmount);
      pendingCount += 1;
      shipFeePending += fee;
    }
  }

  return {
    codPending,
    codDone,
    pendingCount,
    doneCount,
    shipFeePending,
    shipFeeTotal,
    expectedNetPending: codPending - shipFeePending,
  };
}

export interface ReconciliationAggregateRow {
  reconciled: boolean;
  count: number;
  codAmount?: number | null;
  /**
   * Fee already resolved per order (carrierFee ?? shippingFee). The
   * server queries carrierFee-present and carrierFee-null rows as
   * separate aggregates so this fallback stays exact.
   */
  fee?: number | null;
}

/** Same scope/formulas as reconciliationSummary, from DB aggregates. */
export function reconciliationFromAggregates(
  rows: ReconciliationAggregateRow[]
): ReconciliationSummary {
  let codPending = 0;
  let codDone = 0;
  let pendingCount = 0;
  let doneCount = 0;
  let shipFeePending = 0;
  let shipFeeTotal = 0;
  for (const row of rows) {
    const fee = amount(row.fee);
    shipFeeTotal += fee;
    if (row.reconciled) {
      codDone += amount(row.codAmount);
      doneCount += amount(row.count);
    } else {
      codPending += amount(row.codAmount);
      pendingCount += amount(row.count);
      shipFeePending += fee;
    }
  }
  return {
    codPending,
    codDone,
    pendingCount,
    doneCount,
    shipFeePending,
    shipFeeTotal,
    expectedNetPending: codPending - shipFeePending,
  };
}
