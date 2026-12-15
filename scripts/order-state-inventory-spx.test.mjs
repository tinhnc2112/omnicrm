// Test hanh vi: may trang thai don, ton kho exact-row, giam gia dong,
// khoa/doi chieu tao van don SPX, giu reserved khi luu variant.
//   node --test scripts/order-state-inventory-spx.test.mjs
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";

register(
  "data:text/javascript," +
    encodeURIComponent(`
      export async function resolve(specifier, context, next) {
        if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
          try { return await next(specifier + ".ts", context); } catch {}
        }
        return next(specifier, context);
      }
    `)
);

const api = await import("../src/lib/orderApi.ts");
const { planProductWrite } = await import("../src/lib/productDiff.ts");

test("may trang thai: khong hoi sinh don huy/hoan, khong huy don da giao", () => {
  for (const from of ["CANCELLED", "RETURNED"]) {
    for (const to of api.ORDER_STATUSES) {
      assert.equal(api.canTransitionOrderStatus(from, to), from === to, `${from}->${to}`);
    }
    assert.match(api.orderStatusTransitionError(from, "WAITING_SHIPPER"), /không đổi trạng thái/);
  }
  for (const from of ["SHIPPED", "DELIVERED", "PAID"]) {
    assert.equal(api.canTransitionOrderStatus(from, "CANCELLED"), false);
    assert.equal(api.canTransitionOrderStatus(from, "WAITING_SHIPPER"), false);
    assert.equal(api.canTransitionOrderStatus(from, "NEW"), false);
  }
  assert.equal(api.canTransitionOrderStatus("NEW", "CONFIRMED"), true);
  assert.equal(api.canTransitionOrderStatus("WAITING_SHIPPER", "SHIPPED"), true);
  assert.equal(api.canTransitionOrderStatus("SHIPPED", "DELIVERED"), true);
  assert.equal(api.canTransitionOrderStatus("DELIVERED", "PAID"), true);
  assert.equal(api.canTransitionOrderStatus("NEW", "DELIVERED"), false);
  assert.equal(api.orderStatusTransitionError("NEW", "NEW"), null);
  assert.deepEqual([...api.ORDER_PUSHABLE_STATUSES], ["NEW", "PENDING_STOCK", "CONFIRMED", "PACKING", "WAITING_SHIPPER"]);
  assert.equal(api.ORDER_DELETABLE_STATUSES.includes("SHIPPED"), false);
  assert.equal(api.ORDER_DELETABLE_STATUSES.includes("RETURNED"), false);
});

test("van don SPX dang song chan huy/xoa local", () => {
  assert.equal(api.hasActiveSpxWaybill({ carrierProvider: "SPX", carrierTrackingCode: "SPX1", spxStatus: 3 }), true);
  assert.equal(api.hasActiveSpxWaybill({ carrierProvider: "SPX", carrierTrackingCode: "SPX1", spxStatus: 8 }), false);
  assert.equal(api.hasActiveSpxWaybill({ carrierProvider: "GHN", carrierTrackingCode: "G1" }), false);
  assert.equal(api.hasActiveSpxWaybill({ carrierProvider: "SPX", carrierTrackingCode: null }), false);
});

test("giam gia dong tru vao totalPrice, tong va COD", () => {
  const items = api.normalizeOrderItems([
    { productId: "p1", quantity: 2, unitPrice: 50000, discount: 30000 },
    { productId: "p2", quantity: 1, unitPrice: 20000, discount: 20000 },
  ]).items;
  assert.equal(items[0].totalPrice, 70000);
  assert.equal(items[1].totalPrice, 0);
  const f = api.computeOrderFinancials({
    items, shippingFee: 10000, discount: 0, surcharge: 0, transferAmount: 0, isFreeShipping: false,
  });
  assert.deepEqual([f.subtotal, f.totalAmount, f.codAmount], [70000, 80000, 80000]);
});

test("ton kho: chi dong khop kho+bien the, thieu ton bao ro", () => {
  const groups = api.groupInventoryItems([
    { productId: "p1", variantId: "v1", quantity: 2, productName: "Hanh 100g" },
    { productId: "p1", variantId: "v1", quantity: 1 },
  ]);
  assert.equal(groups[0].quantity, 3);
  const rows = [
    { id: "other-wh", warehouseId: "wh2", productId: "p1", variantId: "v1", availableStock: 99 },
    { id: "other-variant", warehouseId: "wh1", productId: "p1", variantId: "v2", availableStock: 99 },
    { id: "exact", warehouseId: "wh1", productId: "p1", variantId: "v1", availableStock: 2 },
  ];
  const insufficient = api.planInventoryDeduction(groups, rows, "wh1", new Map());
  assert.equal(insufficient.ok, false);
  assert.match(insufficient.error, /không đủ tồn kho/);
  const missing = api.planInventoryDeduction(groups, rows.slice(0, 2), "wh1", new Map());
  assert.equal(missing.ok, false);
  assert.match(missing.error, /chưa có tồn kho ở kho của đơn/);
  const allowNeg = api.planInventoryDeduction(groups, rows, "wh1", new Map([["p1", true]]));
  assert.equal(allowNeg.ok, true);
  assert.equal(allowNeg.ops[0].rowId, "exact");
  const enough = api.planInventoryDeduction(
    api.groupInventoryItems([{ productId: "p1", variantId: "v1", quantity: 2 }]),
    rows, "wh1", new Map()
  );
  assert.deepEqual(enough.ops, [{ rowId: "exact", productId: "p1", quantity: 2, allowNegative: false }]);
});

test("claim SPX: dang tao / chua ro / cu / da co ma / trang thai sai", () => {
  const now = 1_700_000_000_000;
  const claimed = api.formatSpxCreateClaim("claimed", "tok1", now - 1000);
  assert.deepEqual(api.parseSpxCreateClaim(claimed), { state: "claimed", token: "tok1", at: now - 1000 });
  assert.equal(api.decideSpxCreate({ status: "NEW", carrierStatus: claimed }, now).action, "in-progress");
  const stale = api.formatSpxCreateClaim("claimed", "tok1", now - api.SPX_CREATE_CLAIM_STALE_MS - 1);
  assert.equal(api.decideSpxCreate({ status: "NEW", carrierStatus: stale }, now).action, "reconcile");
  const uncertain = api.formatSpxCreateClaim("uncertain", "tok1", now - 1000);
  assert.equal(api.decideSpxCreate({ status: "PACKING", carrierStatus: uncertain }, now).action, "reconcile");
  assert.equal(api.decideSpxCreate({ status: "NEW", carrierStatus: null }, now).action, "create");
  assert.equal(api.decideSpxCreate({ status: "NEW", carrierTrackingCode: "SPX1" }, now).action, "blocked");
  for (const status of ["CANCELLED", "RETURNED", "DELIVERED", "SHIPPED", "PAID"]) {
    assert.equal(api.decideSpxCreate({ status }, now).action, "blocked", status);
  }
});

test("trackingNo gui len lech ma cua don thi chan", () => {
  assert.equal(api.spxTrackingMismatchError("SPX1", "SPX1"), null);
  assert.equal(api.spxTrackingMismatchError("SPX1", undefined), null);
  assert.match(api.spxTrackingMismatchError("SPX1", "SPX2"), /không khớp/);
  assert.match(api.spxTrackingMismatchError(null, "SPX2"), /chưa có mã/);
});

test("doi chieu danh sach SPX: khop ma don, khop SDT+COD duy nhat, mo ho thi null", () => {
  const claimAt = 1_700_000_000_000;
  const byCode = api.findSpxListMatch(
    [{ order_info: { spx_tn: "SPX9", order_sn: "VN9", order_id: "0093" } }],
    { orderCode: "0093", phone: "0901234567", codAmount: 100000, claimAt }
  );
  assert.deepEqual(byCode, { trackingNo: "SPX9", orderSn: "VN9" });

  const item = (tn, phone, cod, ctime) => ({
    order_info: { spx_tn: tn, ctime },
    deliver_info: { deliver_phone: phone },
    fulfillment_info: { cod_amount: cod },
  });
  const t = Math.floor(claimAt / 1000) + 60;
  const byPhone = api.findSpxListMatch(
    [item("SPX1", "84901234567", 100000, t), item("SPX2", "84909999999", 100000, t)],
    { orderCode: "0093", phone: "0901234567", codAmount: 100000, claimAt }
  );
  assert.equal(byPhone.trackingNo, "SPX1");
  const ambiguous = api.findSpxListMatch(
    [item("SPX1", "84901234567", 100000, t), item("SPX2", "0901234567", 100000, t)],
    { orderCode: "0093", phone: "0901234567", codAmount: 100000, claimAt }
  );
  assert.equal(ambiguous, null);
  const tooOld = api.findSpxListMatch(
    [item("SPX1", "84901234567", 100000, t - 86400)],
    { orderCode: "0093", phone: "0901234567", codAmount: 100000, claimAt }
  );
  assert.equal(tooOld, null);
  const cancelled = api.findSpxListMatch(
    [{ ...item("SPX1", "84901234567", 100000, t), tracking_info: { canceled_time: t } }],
    { orderCode: "0093", phone: "0901234567", codAmount: 100000, claimAt }
  );
  assert.equal(cancelled, null);
});

const existingProduct = {
  id: "p1", sku: "HANH", barcode: null, name: "Hanh", category: null,
  description: null, unit: "Hộp", weightGrams: 100, costPrice: 10000,
  salePrice: 50000, isCombo: false, comboItems: null, imageUrl: null,
  isActive: true, allowNegativeStock: false, minStockAlert: 5, shippingStock: 3,
  variants: [
    { id: "v1", productId: "p1", sku: "HANH-100", name: "100g", salePrice: 50000, costPrice: null, weightGrams: 100 },
  ],
  // physical 10, available 7 => reserved 3 cho don chua gui.
  inventories: [
    { id: "inv1", warehouseId: "wh1", productId: "p1", variantId: "v1", physicalStock: 10, availableStock: 7 },
  ],
};
const desiredProduct = {
  id: "p1", sku: "HANH", name: "Hanh", unit: "Hộp", weightGrams: 100,
  costPrice: 10000, basePrice: 50000, status: "ACTIVE", minStockAlert: 5,
  variants: [
    { id: "v1", sku: "HANH-100", name: "100g", price: 50000, weightGrams: 100, stockByWarehouse: { wh1: 7 } },
  ],
};

test("luu variant khong reset available xoa reserved", () => {
  // Khong doi available: 0 ghi, reserved giu nguyen.
  assert.equal(planProductWrite(desiredProduct, existingProduct, "wh1", (id) => id).inventoryUpserts.length, 0);
  // Tang available 7 -> 9: physical 10 -> 12, reserved van 3.
  const changed = structuredClone(desiredProduct);
  changed.variants[0].stockByWarehouse.wh1 = 9;
  const plan = planProductWrite(changed, existingProduct, "wh1", (id) => id);
  assert.deepEqual(
    plan.inventoryUpserts.map((u) => [u.physicalStock, u.availableStock]),
    [[12, 9]]
  );
  // Chuyen kho: reserved 3 chuyen theo sang kho dich.
  const moved = structuredClone(desiredProduct);
  moved.variants[0].stockByWarehouse = { wh2: 7 };
  const movePlan = planProductWrite(moved, existingProduct, "wh1", (id) => id);
  assert.deepEqual(movePlan.inventoryDeleteIds, ["inv1"]);
  assert.deepEqual(
    movePlan.inventoryUpserts.map((u) => [u.warehouseId, u.physicalStock, u.availableStock]),
    [["wh2", 10, 7]]
  );
});

test("van don SPX da huy (ma 8 hoac chu Cancelled) thi huy/xoa local duoc", async () => {
  const { spxIndicatesCancelled } = await import("../src/lib/spxOrderStatus.ts");
  // Ca don 0130: huy tren SPX, dong bo ve chu Cancelled, ma so van 3.
  const dup = {
    status: "WAITING_SHIPPER",
    carrierProvider: "SPX",
    carrierTrackingCode: "SPXVN06327649544C",
    spxStatus: 3,
    spxStatusText: "Cancelled — Cancelled",
  };
  assert.equal(api.isSpxWaybillCancelled(dup), true);
  assert.equal(api.hasActiveSpxWaybill(dup), false);
  assert.equal(api.isOrderDeletable(dup), true);
  // Ma so 8 (huy trong app) cung xoa duoc o WAITING_SHIPPER.
  assert.equal(api.isOrderDeletable({ ...dup, spxStatus: 8, spxStatusText: "Đã hủy" }), true);
  // Van don con song: khong xoa, ke ca trang thai NEW.
  const live = { ...dup, spxStatusText: "Đang chờ lấy hàng" };
  assert.equal(api.hasActiveSpxWaybill(live), true);
  assert.equal(api.isOrderDeletable(live), false);
  assert.equal(api.isOrderDeletable({ ...live, status: "NEW" }), false);
  // Da giao cho DVVC thi du van don huy cung khong xoa.
  assert.equal(api.isOrderDeletable({ ...dup, status: "SHIPPED" }), false);
  // Don thuong chua van don van xoa duoc nhu cu.
  assert.equal(
    api.isOrderDeletable({ status: "NEW", carrierProvider: null, carrierTrackingCode: null }),
    true
  );
  // Nhan dien huy tu hanh trinh SPX.
  assert.equal(spxIndicatesCancelled({ canceledTime: 1797312572 }), true);
  assert.equal(spxIndicatesCancelled({ statusText: "Cancelled — Cancelled" }), true);
  assert.equal(spxIndicatesCancelled({ statusText: "Đang chờ lấy hàng" }), false);
  assert.equal(spxIndicatesCancelled({}), false);
});
