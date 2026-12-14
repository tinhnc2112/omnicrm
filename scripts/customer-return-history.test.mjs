import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const { resolveSpxOrderStatus, spxIndicatesReturning } = await import("../src/lib/spxOrderStatus.ts");
const { isReturnStatus, recordCustomerReturnHistory } = await import("../src/lib/customerReturnHistory.ts");

test("SPX returned_time cập nhật hoàn kể cả sau giao/thu tiền", () => {
  for (const from of ["WAITING_SHIPPER", "SHIPPED", "DELIVERED", "PAID", "RETURNING", "PARTIAL_RETURN"]) {
    assert.equal(resolveSpxOrderStatus({ returnedTime: 1797000000, deliveredTime: 1796000000 }, from), "RETURNED");
  }
  assert.equal(resolveSpxOrderStatus({ returnedTime: 1797000000 }, "CANCELLED"), null);
  assert.equal(resolveSpxOrderStatus({ deliveredTime: 1796000000 }, "RETURNING"), null);
});

test("SPX đang hoàn chưa có returned_time thành RETURNING", () => {
  assert.equal(spxIndicatesReturning({ statusText: "Return — Returning to sender" }), true);
  assert.equal(resolveSpxOrderStatus({ statusText: "Đang hoàn hàng" }, "SHIPPED"), "RETURNING");
  assert.equal(resolveSpxOrderStatus({ statusText: "Đang giao hàng" }, "SHIPPED"), null);
});

test("lịch sử hoàn upsert theo đơn, không tạo trùng", async () => {
  const rows = new Map();
  const prisma = {
    customerReturnHistory: {
      upsert: async ({ where, create, update }) => {
        const old = rows.get(where.orderId);
        const row = old ? { ...old, ...update } : { id: "h1", ...create };
        rows.set(where.orderId, row);
        return row;
      },
      count: async () => rows.size,
    },
    order: { count: async () => 4 },
    customer: { update: async () => ({}) },
  };
  const order = { id: "o1", code: "0044", customerId: "c1", customerName: "Khách", carrierTrackingCode: "SPX1" };
  await recordCustomerReturnHistory(prisma, order, { status: "RETURNING", source: "SPX_SYNC" });
  await recordCustomerReturnHistory(prisma, order, { status: "RETURNED", returnedAt: 1797000000, source: "SPX_SYNC" });
  assert.equal(rows.size, 1);
  assert.equal(rows.get("o1").status, "RETURNED");
  assert.equal(rows.get("o1").orderCode, "0044");
  assert.equal(isReturnStatus("PARTIAL_RETURN"), true);
});

test("UI/API có lọc và hiển thị hoàn hàng", () => {
  const orders = fs.readFileSync(new URL("../src/app/orders/page.tsx", import.meta.url), "utf8");
  const customers = fs.readFileSync(new URL("../src/app/customers/page.tsx", import.meta.url), "utf8");
  const reports = fs.readFileSync(new URL("../src/app/reports/page.tsx", import.meta.url), "utf8");
  assert.match(orders, /Đang hoàn hàng/);
  assert.match(orders, /Đã hoàn hàng/);
  assert.match(customers, /Có đơn hoàn/);
  assert.match(customers, /Lịch sử hoàn hàng/);
  assert.match(reports, /RETURNING,PARTIAL_RETURN,RETURNED/);
});
