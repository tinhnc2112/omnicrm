// Test focused cho worker B (orders/products/spx label):
//   node --test scripts/order-api.test.mjs
// Khong can DB / node_modules: chi test logic thuan + mock query count.
// Loader duoi day map import tuong doi khong duoi (kieu TS/Next) sang
// file .ts de Node type-stripping doc duoc.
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

const orderApi = await import("../src/lib/orderApi.ts");
const orderCode = await import("../src/lib/orderCode.ts");
const productDiff = await import("../src/lib/productDiff.ts");
const orderReuse = await import("../src/lib/orderReuse.ts");

const {
  normalizeOrderItems,
  checkItemsAgainstCatalog,
  computeOrderFinancials,
  normalizeAddressPatch,
  parseOrdersQuery,
  ordersCursorWhere,
  encodeOrdersCursor,
  duplicateOrderWhere,
  phoneStoredVariants,
} = orderApi;

// ---------------------------------------------------------------- items
test("normalizeOrderItems: chuan hoa + tinh lai totalPrice, bo qua gia client", () => {
  const r = normalizeOrderItems([
    { productId: "p1", variantId: "v1", productName: "Hanh", quantity: 2, unitPrice: 50000, totalPrice: 1 },
  ]);
  assert.equal(r.ok, true);
  assert.equal(r.items[0].totalPrice, 100000);
});

test("normalizeOrderItems: chan so luong/gia khong hop le", () => {
  for (const bad of [
    [{ productId: "p1", quantity: 0, unitPrice: 1000 }],
    [{ productId: "p1", quantity: 1.5, unitPrice: 1000 }],
    [{ productId: "p1", quantity: -2, unitPrice: 1000 }],
    [{ productId: "p1", quantity: 1, unitPrice: -1000 }],
    [{ productId: "p1", quantity: 1, unitPrice: "abc" }],
    [{ quantity: 1, unitPrice: 1000 }],
    [{ productId: "p1", quantity: 1, unitPrice: 1000, discount: 2000 }],
  ]) {
    assert.equal(normalizeOrderItems(bad).ok, false, JSON.stringify(bad));
  }
});

test("checkItemsAgainstCatalog: variant phai thuoc dung product", () => {
  const items = normalizeOrderItems([
    { productId: "p1", variantId: "v-cua-p2", quantity: 1, unitPrice: 1000 },
  ]).items;
  const err = checkItemsAgainstCatalog(
    items,
    [{ id: "p1" }, { id: "p2" }],
    [{ id: "v-cua-p2", productId: "p2" }]
  );
  assert.match(err, /không thuộc sản phẩm/);
  assert.equal(
    checkItemsAgainstCatalog(items, [{ id: "p1" }], [{ id: "v-cua-p2", productId: "p1" }]),
    null
  );
  assert.match(checkItemsAgainstCatalog(items, [], []), /không còn trong danh mục/);
});

// ------------------------------------------------------------- financial
test("computeOrderFinancials: tong/COD/isPaid do server tinh", () => {
  const items = normalizeOrderItems([
    { productId: "p1", quantity: 2, unitPrice: 50000 },
    { productId: "p2", quantity: 1, unitPrice: 30000 },
  ]).items;
  const f = computeOrderFinancials({
    items,
    shippingFee: 20000,
    discount: 10000,
    surcharge: 5000,
    transferAmount: 45000,
    isFreeShipping: false,
  });
  assert.deepEqual(
    [f.subtotal, f.totalAmount, f.codAmount, f.isPaid],
    [130000, 145000, 100000, false]
  );
  const free = computeOrderFinancials({
    items, shippingFee: 20000, discount: 0, surcharge: 0,
    transferAmount: 130000, isFreeShipping: true,
  });
  assert.deepEqual([free.shippingFee, free.totalAmount, free.codAmount, free.isPaid], [0, 130000, 0, true]);
  const overDiscount = computeOrderFinancials({
    items, shippingFee: 0, discount: 999999, surcharge: 0,
    transferAmount: 0, isFreeShipping: false,
  });
  assert.equal(overDiscount.totalAmount, 0);
});

// --------------------------------------------------------------- address
test("normalizeAddressPatch: cau truc la nguon, khong nhan doi dia chi", () => {
  const a = normalizeAddressPatch(
    {},
    {
      customerAddress: "So 1, Xa A, Huyen B, Tinh C",
      province: "Tinh C", district: "Huyen B", ward: "Xa A", detailAddress: "So 1",
    }
  );
  assert.equal(a.fullAddress, "So 1, Xa A, Huyen B, Tinh C");
  assert.equal(a.customerAddress, a.fullAddress);
  assert.equal(a.shippingAddress, "So 1");
  assert.equal(a.shippingProvince, "Tinh C");
});

test("normalizeAddressPatch: detailAddress = nguyen chuoi day du thi tach lai", () => {
  const raw = "So 9, Xa X, Huyen Y, Tinh Z";
  const a = normalizeAddressPatch(
    { province: "Tinh Cu", district: "Huyen Cu", ward: "Xa Cu", detailAddress: "So 1", fullAddress: "So 1, Xa Cu, Huyen Cu, Tinh Cu" },
    { customerAddress: raw, fullAddress: raw, detailAddress: raw },
    () => ({ detail: "So 9", hamlet: "", ward: "Xa X", district: "Huyen Y", province: "Tinh Z" })
  );
  assert.equal(a.shippingProvince, "Tinh Z");
  assert.equal(a.shippingAddress, "So 9");
  assert.equal(a.fullAddress, raw);
});

test("normalizeAddressPatch: chuoi tho khong tach duoc thi xoa cau truc cu", () => {
  const a = normalizeAddressPatch(
    { province: "Tinh Cu", district: "Huyen Cu", ward: "Xa Cu", detailAddress: "So 1", fullAddress: "dia chi cu" },
    { customerAddress: "dia chi moi khong ro" },
    () => null
  );
  assert.equal(a.shippingProvince, "");
  assert.equal(a.fullAddress, "dia chi moi khong ro");
  assert.equal(normalizeAddressPatch({}, { customerName: "x" }), null);
});

// ------------------------------------------------------------ pagination
test("parseOrdersQuery: khong tham so = phan trang mac dinh, khong tai toan bo", () => {
  const q = parseOrdersQuery(new URLSearchParams());
  assert.equal(q.paginated, true);
  assert.equal(q.page, 1);
  assert.equal(q.pageSize, 50);
  const capped = parseOrdersQuery(new URLSearchParams("pageSize=99999"));
  assert.equal(capped.pageSize, 200);
  const recon = parseOrdersQuery(
    new URLSearchParams("status=DELIVERED,PAID&paymentMethod=COD&reconciled=false")
  );
  assert.equal(recon.where.paymentMethod, "COD");
  assert.equal(recon.where.reconciled, false);
  assert.ok(parseOrdersQuery(new URLSearchParams("paymentMethod=SAI")).error);
  assert.ok(parseOrdersQuery(new URLSearchParams("reconciled=maybe")).error);
});

test("parseOrdersQuery: loc/tim kiem/phan trang + counts khong kem status", () => {
  const q = parseOrdersQuery(
    new URLSearchParams("page=2&pageSize=500&q=nguyen&status=NEW,CONFIRMED&dateFrom=2026-12-01&dateTo=2026-12-08&channelId=fb_1&warehouseId=wh1")
  );
  assert.equal(q.paginated, true);
  assert.equal(q.page, 2);
  assert.equal(q.pageSize, 200); // tran
  assert.deepEqual(q.where.status, { in: ["NEW", "CONFIRMED"] });
  assert.equal(q.whereWithoutStatus.status, undefined);
  assert.equal(q.where.channelId, "fb_1");
  assert.equal(q.where.warehouseId, "wh1");
  assert.ok(Array.isArray(q.where.OR));
  // dateTo ngay VN bao gom ca ngay 08/12: lt dau ngay 09/12 VN
  assert.equal(q.where.createdAt.lt.toISOString(), "2026-12-08T17:00:00.000Z");
  assert.equal(q.where.createdAt.gte.toISOString(), "2026-11-30T17:00:00.000Z");
});

test("parseOrdersQuery: status/cursor sai bi chan; cursor roundtrip", () => {
  assert.ok(parseOrdersQuery(new URLSearchParams("status=SAI")).error);
  assert.ok(parseOrdersQuery(new URLSearchParams("cursor=!!!")).error);
  const cursor = encodeOrdersCursor(new Date("2026-12-08T00:00:00Z"), "order_1");
  const q = parseOrdersQuery(new URLSearchParams(`cursor=${cursor}&pageSize=10`));
  assert.equal(q.cursor.id, "order_1");
  const where = ordersCursorWhere(q.where, q.cursor);
  assert.ok(Array.isArray(where.AND));
});

// ------------------------------------------------------- duplicate lookup
test("duplicateOrderWhere: WHERE theo customerId + dang SDT, khong quet toan bo", () => {
  assert.deepEqual(phoneStoredVariants("0901234567"), [
    "0901234567", "+84901234567", "84901234567", "0084901234567",
  ]);
  const where = duplicateOrderWhere("cust_1", "0901234567");
  assert.equal(where.OR.length, 3);
  assert.deepEqual(where.OR[0], { customerId: "cust_1" });
  assert.deepEqual(where.OR[2], { customerPhone: { endsWith: "901234567" } });
  assert.equal(duplicateOrderWhere(null, null), null);
});

test("chooseReusableNewOrder giu semantics tren ung vien da loc bang WHERE", () => {
  const candidates = [
    { id: "a", customerId: "khac", customerPhone: "+84901234567", status: "NEW", createdAt: "2026-12-08T10:00:00Z", items: [{}] },
    { id: "b", customerId: "cust_1", customerPhone: "", status: "NEW", createdAt: "2026-12-08T09:00:00Z", items: [] },
    { id: "c", customerId: "cust_1", customerPhone: "", status: "WAITING_SHIPPER", createdAt: "2026-12-08T11:00:00Z", items: [] },
  ];
  assert.equal(orderReuse.chooseReusableNewOrder(candidates, "cust_1", "0901234567").id, "b");
});

// ------------------------------------------------------------ order code
function mockCounterTx({ counter, existingCodes }) {
  const state = { counter, queries: 0, scannedCodes: 0 };
  const tx = {
    async $queryRaw(strings, ...values) {
      state.queries++;
      const sql = strings.join("?");
      if (sql.includes("UPDATE app_config")) {
        if (state.counter === null) return [];
        state.counter += 1;
        return [{ value: String(state.counter) }];
      }
      if (sql.includes("INSERT INTO app_config")) {
        // Khoi tao tu max: mock quet existingCodes (chi lan dau)
        state.scannedCodes += existingCodes.size;
        if (state.counter === null) {
          state.counter = Math.max(0, ...[...existingCodes].map(Number));
        }
        return [];
      }
      throw new Error("unexpected sql: " + sql);
    },
    order: {
      async findUnique({ where }) {
        state.queries++;
        return existingCodes.has(where.code) ? { id: "x" } : null;
      },
    },
  };
  return { tx, state };
}

test("nextOrderCodeTx: O(1) query, khong quet code khi bo dem da co", async () => {
  const existing = new Set(Array.from({ length: 5000 }, (_, i) => String(i + 1).padStart(4, "0")));
  const { tx, state } = mockCounterTx({ counter: 5000, existingCodes: existing });
  assert.equal(await orderCode.nextOrderCodeTx(tx), "5001");
  assert.equal(state.queries, 2); // 1 UPDATE atomic + 1 lookup trung
  assert.equal(state.scannedCodes, 0);
  console.log(`[bench] cap ma don voi 5000 don cu: ${state.queries} query, quet ${state.scannedCodes} code (cu: doc 5000 code)`);
});

test("nextOrderCodeTx: khoi tao tu max 1 lan + nhay qua ma da dung", async () => {
  const existing = new Set(["0001", "0002", "0007"]);
  const { tx, state } = mockCounterTx({ counter: null, existingCodes: existing });
  assert.equal(await orderCode.nextOrderCodeTx(tx), "0008");
  assert.equal(state.scannedCodes, 3);
  // Bo dem tut hau: counter=1 nhung 0002 da dung -> nhay sang 0003
  const lag = mockCounterTx({ counter: 1, existingCodes: new Set(["0002"]) });
  assert.equal(await orderCode.nextOrderCodeTx(lag.tx), "0003");
});

test("nextOrderCodeTx: cap ma tuan tu khong trung (mo phong khoa dong)", async () => {
  const existing = new Set();
  const { tx } = mockCounterTx({ counter: 41, existingCodes: existing });
  const codes = [];
  for (let i = 0; i < 50; i++) codes.push(await orderCode.nextOrderCodeTx(tx));
  assert.equal(new Set(codes).size, 50);
  assert.equal(codes[0], "0042");
  assert.equal(codes[49], "0091");
});

// ------------------------------------------------------------ product diff
const existingProduct = {
  id: "p1", sku: "HANH", barcode: null, name: "Hanh", category: null,
  description: null, unit: "Hộp", weightGrams: 100, costPrice: 10000,
  salePrice: 50000, isCombo: false, comboItems: null, imageUrl: null,
  isActive: true, allowNegativeStock: false, minStockAlert: 5, shippingStock: 3,
  variants: [
    { id: "v1", productId: "p1", sku: "HANH-100", name: "100g", salePrice: 50000, costPrice: null, weightGrams: 100 },
  ],
  inventories: [
    { id: "inv1", warehouseId: "wh1", productId: "p1", variantId: "v1", physicalStock: 10, availableStock: 10 },
  ],
};
const desiredProduct = {
  id: "p1", sku: "HANH", name: "Hanh", unit: "Hộp", weightGrams: 100,
  costPrice: 10000, basePrice: 50000, status: "ACTIVE", minStockAlert: 5,
  variants: [
    { id: "v1", sku: "HANH-100", name: "100g", price: 50000, weightGrams: 100, stockByWarehouse: { wh1: 10 } },
  ],
};

test("planProductWrite: khong doi thi 0 ghi (truoc day ghi lai toan bo)", () => {
  const plan = productDiff.planProductWrite(desiredProduct, existingProduct, "wh1", (id) => id);
  assert.equal(productDiff.planWriteCount(plan), 0);
  console.log("[bench] luu san pham khong doi: 0 ghi (cu: upsert moi product/variant/inventory cua toan danh muc)");
});

test("planProductWrite: doi ton 1 kho chi ghi 1 dong inventory", () => {
  const changed = structuredClone(desiredProduct);
  changed.variants[0].stockByWarehouse.wh1 = 7;
  const plan = productDiff.planProductWrite(changed, existingProduct, "wh1", (id) => id);
  assert.equal(productDiff.planWriteCount(plan), 1);
  assert.equal(plan.inventoryUpserts[0].existingId, "inv1");
  assert.equal(plan.inventoryUpserts[0].availableStock, 7);
});

test("planProductWrite: chuyen kho xoa dong ton kho nguon, cong kho dich", () => {
  const moved = structuredClone(desiredProduct);
  moved.variants[0].stockByWarehouse = { wh2: 10 };
  const plan = productDiff.planProductWrite(moved, existingProduct, "wh1", (id) => id);
  assert.deepEqual(plan.inventoryDeleteIds, ["inv1"]);
  assert.equal(plan.inventoryUpserts.length, 1);
  assert.equal(plan.inventoryUpserts[0].warehouseId, "wh2");
});

test("planProductWrite: san pham moi + xoa variant cu", () => {
  const fresh = productDiff.planProductWrite(desiredProduct, null, "wh1", (id) => id);
  assert.equal(fresh.productIsNew, true);
  assert.equal(fresh.variantUpserts.length, 1);
  assert.equal(fresh.inventoryUpserts.length, 1);
  const noVariants = { ...structuredClone(desiredProduct), variants: [], availableStock: 4, physicalStock: 4 };
  const plan = productDiff.planProductWrite(noVariants, existingProduct, "wh1", (id) => id);
  assert.deepEqual(plan.variantDeleteIds, ["v1"]);
  assert.equal(plan.inventoryUpserts[0].variantId, null);
});

// ------------------------------------------------------------- spx label
test("getOrdersForLabels: 2 query cho ca lo, select hep theo id", async () => {
  const labelQueries = await import("../src/lib/spxLabelQueries.ts");
  const calls = [];
  const client = {
    order: {
      async findMany(args) {
        calls.push(["order", args]);
        return args.where.id.in.map((id) => ({
          id, code: id, status: "WAITING_SHIPPER", carrierTrackingCode: "SPX1",
          customerName: "A", customerPhone: "0901234567", receiverName: null,
          receiverPhone: null, shippingProvince: "", shippingDistrict: "",
          shippingWard: "", shippingAddress: "", fullAddress: "", customerAddress: null,
          items: [{ productId: "p1", variantId: "v1", productName: "Hanh", sku: "HANH", quantity: 1, weightGrams: 100 }],
        }));
      },
    },
    product: {
      async findMany(args) {
        calls.push(["product", args]);
        return [{ id: "p1", name: "HANH", sku: "HANH", weightGrams: 100, variants: [] }];
      },
    },
  };
  const ids = Array.from({ length: 20 }, (_, i) => `order_${i}`);
  const { orders, products } = await labelQueries.getOrdersForLabels(ids, client);
  assert.equal(orders.length, 20);
  assert.equal(products.length, 1);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0][1].where, { id: { in: ids } });
  assert.equal(calls[0][1].select.items.select.productId, true);
  console.log(`[bench] nhan 20 don: ${calls.length} query (cu: 20 lan getOrders+getProducts toan bang)`);
});

test("normalizeAddressPatch: structured rong het + chuoi tho thi giu chuoi tho", () => {
  const a = normalizeAddressPatch(
    {},
    { customerAddress: "Thon 1, Xa A, Huyen B, Tinh C", province: "", district: "", ward: "", detailAddress: "" },
    () => ({ detail: "Thon 1", hamlet: "", ward: "Xa A", district: "Huyen B", province: "Tinh C" })
  );
  assert.equal(a.fullAddress, "Thon 1, Xa A, Huyen B, Tinh C");
  assert.equal(a.shippingProvince, "Tinh C");
  // Xoa rieng 1 cap hanh chinh (khong gui chuoi tho) van la structured
  const b = normalizeAddressPatch(
    { province: "Tinh C", district: "Huyen B", ward: "Xa A", detailAddress: "So 1" },
    { province: "" }
  );
  assert.equal(b.shippingProvince, "");
  assert.equal(b.shippingDistrict, "Huyen B");
});
