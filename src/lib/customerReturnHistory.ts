// Lịch sử hoàn hàng bền vững theo khách.
//
// Bảng customer_return_history là snapshot riêng: đơn đổi trạng thái,
// bị xóa hoặc khách đổi tên/SĐT thì lịch sử vẫn còn để nhận diện khách
// từng hoàn hàng. Một đơn chỉ có một bản ghi (orderId unique); các mốc
// RETURNING -> PARTIAL_RETURN -> RETURNED cập nhật cùng bản ghi, không
// tạo trùng và không tự xóa khi trạng thái đơn thay đổi.

export const RETURN_STATUSES = ["RETURNING", "PARTIAL_RETURN", "RETURNED"] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export function isReturnStatus(status: unknown): status is ReturnStatus {
  return (RETURN_STATUSES as readonly string[]).includes(String(status || ""));
}

export interface ReturnOrderSnapshot {
  id: string;
  code?: string | null;
  orderCode?: string | null;
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  receiverPhone?: string | null;
  carrierTrackingCode?: string | null;
  spxStatusText?: string | null;
  status?: string | null;
  updatedAt?: Date | string | null;
}

export interface RecordReturnOptions {
  status: ReturnStatus;
  returnedAt?: Date | string | number | null;
  reason?: string | null;
  source?: "MANUAL" | "SPX_SYNC" | "BACKFILL";
}

function toDate(value: RecordReturnOptions["returnedAt"]): Date | null {
  if (value == null || value === "") return null;
  // SPX returned_time là Unix seconds.
  const date =
    typeof value === "number"
      ? new Date(value > 1e12 ? value : value * 1000)
      : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

async function refreshCustomerReturnRate(prisma: any, customerId: string | null) {
  if (!customerId) return;
  const [returnCount, outcomeCount] = await Promise.all([
    prisma.customerReturnHistory.count({ where: { customerId } }),
    prisma.order.count({
      where: {
        customerId,
        status: { in: ["DELIVERED", "PAID", "RETURNING", "PARTIAL_RETURN", "RETURNED"] },
      },
    }),
  ]);
  const denominator = Math.max(outcomeCount, returnCount, 1);
  const returnRate = Math.round((returnCount / denominator) * 1000) / 10;
  await prisma.customer
    .update({ where: { id: customerId }, data: { returnRate } })
    .catch(() => {});
}

/**
 * Ghi/cập nhật lịch sử hoàn cho một đơn. Dùng được cả với Prisma client
 * thường và transaction client. Trả null nếu trạng thái không phải hoàn.
 */
export async function recordCustomerReturnHistory(
  prisma: any,
  order: ReturnOrderSnapshot,
  options: RecordReturnOptions
) {
  if (!order?.id || !isReturnStatus(options.status)) return null;
  const returnedAt = toDate(options.returnedAt) || toDate(order.updatedAt) || new Date();
  const data = {
    customerId: order.customerId || null,
    customerName: String(order.customerName || "Khách hàng"),
    customerPhone: order.customerPhone || order.receiverPhone || null,
    orderCode: String(order.code || order.orderCode || order.id),
    trackingCode: order.carrierTrackingCode || null,
    status: options.status,
    returnedAt,
    reason: options.reason || order.spxStatusText || null,
    source: options.source || "MANUAL",
  };
  const row = await prisma.customerReturnHistory.upsert({
    where: { orderId: order.id },
    create: { orderId: order.id, ...data },
    update: data,
  });
  await refreshCustomerReturnRate(prisma, data.customerId);
  return row;
}

/** Backfill mọi đơn đang ở trạng thái hoàn; chạy lại không tạo trùng. */
export async function backfillCustomerReturnHistory(prisma: any) {
  const orders = await prisma.order.findMany({
    where: { status: { in: [...RETURN_STATUSES] } },
    select: {
      id: true,
      code: true,
      customerId: true,
      customerName: true,
      customerPhone: true,
      receiverPhone: true,
      carrierTrackingCode: true,
      spxStatusText: true,
      status: true,
      updatedAt: true,
    },
    orderBy: { createdAt: "asc" },
  });
  for (const order of orders) {
    await recordCustomerReturnHistory(prisma, order, {
      status: order.status as ReturnStatus,
      returnedAt: order.updatedAt,
      reason: order.spxStatusText,
      source: "BACKFILL",
    });
  }
  const customerIds = new Set(orders.map((o: any) => o.customerId).filter(Boolean));
  return { orders: orders.length, customers: customerIds.size };
}

/**
 * Xoa lich su hoan gia tao boi loi nhan dien giao mot phan (don con cho
 * lay/dang giao/da giao toan bo nhung tung bi gan PARTIAL_RETURN), roi
 * tinh lai returnRate. Chi xoa ban ghi PARTIAL_RETURN cua dung don.
 */
export async function removeFalsePartialReturnHistory(
  prisma: any,
  order: ReturnOrderSnapshot
) {
  if (!order?.id) return 0;
  const existing = await prisma.customerReturnHistory.findUnique({
    where: { orderId: order.id },
    select: { customerId: true, status: true },
  });
  if (!existing || existing.status !== "PARTIAL_RETURN") return 0;
  const deleted = await prisma.customerReturnHistory.deleteMany({
    where: { orderId: order.id, status: "PARTIAL_RETURN" },
  });
  await refreshCustomerReturnRate(prisma, existing.customerId || order.customerId || null);
  return deleted.count;
}
