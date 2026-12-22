// Giao một phần SPX (allow_partial_delivery). Run:
//   node --test scripts/spx-partial-delivery.test.mjs
// Pure payload/logic + source contracts; no DB/network/real shipments.
// batch_check thật (không tạo vận đơn) kiểm chứng riêng qua action "fee"
// trên production sau deploy — test này mô phỏng khối phí batch_check.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

register(
  "data:text/javascript," +
    encodeURIComponent(`
      export async function resolve(specifier, context, next) {
        if (specifier === "@prisma/client") {
          return {
            url: "data:text/javascript," + encodeURIComponent(
              "export class PrismaClient {} export const Prisma = {};"
            ),
            shortCircuit: true,
          };
        }
        if (specifier.startsWith("@/")) {
          const base = "file://" + process.cwd() + "/src/" + specifier.slice(2);
          try { return await next(base + ".ts", context); } catch {}
          try { return await next(base + "/index.ts", context); } catch {}
          return next(base, context);
        }
        if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
          try { return await next(specifier + ".ts", context); } catch {}
        }
        return next(specifier, context);
      }
      export async function load(url, context, next) {
        if (url.endsWith(".json")) {
          return next(url, { ...context, importAttributes: { type: "json" } });
        }
        return next(url, context);
      }
    `)
);

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const {
  parseSpxPartialDeliveryChoice,
  resolveSpxPartialDelivery,
  extractSpxPartialDeliveryFee,
  mergeSpxPartialDeliveryMarker,
  parseSpxPartialDeliveryMarker,
  preserveSpxPartialDeliveryMarker,
} = await import("../src/lib/spxPartialDelivery.ts");
const { buildSpxOrderPayload, buildSpxUpdateV2Payload } = await import(
  "../src/lib/spxClient.ts"
);
const { buildWebCreatePayload, buildVoucherOrderInfo } = await import(
  "../src/lib/spxCookieClient.ts"
);
const { resolveSpxOrderStatus, spxIndicatesPartialReturn } = await import(
  "../src/lib/spxOrderStatus.ts"
);

const sender = {
  name: "Gia vị Kinh Môn",
  phone: "0900000001",
  state: "Hải Dương",
  city: "Kinh Môn",
  district: "Thất Hùng",
  detailAddress: "Đội 3",
};
const input = {
  orderCode: "9999",
  customerName: "Khách Test",
  customerPhone: "0900000002",
  deliverState: "Hải Dương",
  deliverCity: "Kinh Môn",
  deliverDistrict: "Thất Hùng",
  deliverDetail: "Số 1",
  items: [
    { name: "HANH 100g", sku: "HANH", weightGrams: 100, price: 50000, quantity: 1 },
    { name: "TOI 100g", sku: "TOI", weightGrams: 100, price: 46000, quantity: 1 },
  ],
  totalWeightGrams: 200,
  codAmount: 96000,
  isCod: true,
};

test("cookie payload: mặc định giao một phần TẮT, bật rõ ràng thì 1 + bưu tá gọi trước", () => {
  const off = buildWebCreatePayload(input, sender, 1700000000);
  assert.equal(off.fulfillment_info.allow_partial_delivery, 0);
  assert.equal(buildVoucherOrderInfo(off).allow_partial_delivery, 0);
  const on = buildWebCreatePayload(
    { ...input, allowPartialDelivery: true },
    sender,
    1700000000
  );
  assert.equal(on.fulfillment_info.allow_partial_delivery, 1);
  assert.equal(on.fulfillment_info.rider_call_before_partial_delivery, 1);
  assert.equal(buildVoucherOrderInfo(on).allow_partial_delivery, 1);
  // Đồng kiểm vẫn mặc định bật, thử hàng luôn tắt.
  assert.equal(on.fulfillment_info.allow_mutual_check, 1);
  assert.equal(on.fulfillment_info.allow_try_on, 0);
});

test("official payload + update V2: mặc định tắt, bật rõ ràng thì 1", () => {
  const config = { sender, payer: "SHOP" };
  assert.equal(
    buildSpxOrderPayload(input, config, 1700000000).fulfillment_info
      .allow_partial_delivery,
    0
  );
  assert.equal(
    buildSpxOrderPayload({ ...input, allowPartialDelivery: true }, config, 1700000000)
      .fulfillment_info.allow_partial_delivery,
    1
  );
  const base = {
    trackingNo: "SPXVN000000000000C",
    orderId: "9999",
    sender,
    deliver: {
      name: "Khách Test",
      phone: "0900000002",
      state: "Hải Dương",
      city: "Kinh Môn",
      district: "Thất Hùng",
      detailAddress: "Số 1",
    },
    parcelWeightKg: 0.2,
    parcelItemName: "HANH 100g, TOI 100g",
    parcelItemQuantity: 2,
    paymentRole: 1,
    codCollection: 1,
    codAmount: 96000,
    pickupTime: 1700000000,
  };
  assert.equal(buildSpxUpdateV2Payload(base).allow_partial_delivery, 0);
  assert.equal(
    buildSpxUpdateV2Payload({ ...base, allowPartialDelivery: true })
      .allow_partial_delivery,
    1
  );
});

test("validate + resolve + phí: chỉ boolean, mặc định tắt, không bịa phí", () => {
  assert.deepEqual(parseSpxPartialDeliveryChoice({}), { ok: true, value: undefined });
  assert.deepEqual(parseSpxPartialDeliveryChoice({ allowPartialDelivery: true }), {
    ok: true,
    value: true,
  });
  assert.equal(parseSpxPartialDeliveryChoice({ allowPartialDelivery: "true" }).ok, false);
  assert.equal(
    parseSpxPartialDeliveryChoice({
      allowPartialDelivery: true,
      allow_partial_delivery: false,
    }).ok,
    false
  );
  assert.equal(resolveSpxPartialDelivery(undefined, undefined), false);
  assert.equal(resolveSpxPartialDelivery(undefined, true), true);
  assert.equal(resolveSpxPartialDelivery(false, true), false);
  assert.equal(extractSpxPartialDeliveryFee({ partial_delivery_service_fee: 0 }), 0);
  assert.equal(
    extractSpxPartialDeliveryFee({ estimated_partial_delivery_service_fee: 2000 }),
    2000
  );
  assert.equal(extractSpxPartialDeliveryFee({ estimated_shipping_fee: 15000 }), undefined);
});

test("marker carrierNote: ghi/đọc/giữ khi ghi đè ghi chú", () => {
  const note = mergeSpxPartialDeliveryMarker("ghi chú cũ", true, 0);
  assert.match(note, /SPX giao một phần: BẬT/);
  assert.deepEqual(parseSpxPartialDeliveryMarker(note), {
    allowPartialDelivery: true,
    partialDeliveryFee: 0,
  });
  const off = mergeSpxPartialDeliveryMarker(note, false);
  assert.equal(parseSpxPartialDeliveryMarker(off).allowPartialDelivery, false);
  assert.equal(preserveSpxPartialDeliveryMarker(off, "ghi chú mới").includes("TẮT"), true);
});

test("trạng thái: đăng ký giao một phần không thành Hoàn 1 phần", () => {
  const registered = {
    allowPartialDelivery: true,
    codAmount: 160000,
    // Portal SPX tra origin_cod_amount=0 cho van don thuong chua giao.
    originCodAmount: 0,
    statusText: "Pending Pickup — Pending Pickup",
    events: [{ status: "Manifested", description: "Người gửi đang chuẩn bị hàng" }],
  };
  assert.equal(spxIndicatesPartialReturn(registered), false);
  assert.equal(resolveSpxOrderStatus(registered, "WAITING_SHIPPER"), null);
  assert.equal(
    resolveSpxOrderStatus(registered, "PARTIAL_RETURN"),
    "WAITING_SHIPPER"
  );
  // Da lay hang/dang giao, COD chua dieu chinh: chi SHIPPED.
  const inTransit = {
    ...registered,
    pickupTime: 1700000000,
    statusText: "In Transit — In Transit",
  };
  assert.equal(resolveSpxOrderStatus(inTransit, "WAITING_SHIPPER"), "SHIPPED");
  assert.equal(resolveSpxOrderStatus(inTransit, "PARTIAL_RETURN"), "SHIPPED");
  // Da giao toan bo: DELIVERED, ke ca co tick giao mot phan.
  const delivered = {
    ...inTransit,
    deliveredTime: 1700003600,
    statusText: "Delivered — Delivered",
  };
  assert.equal(resolveSpxOrderStatus(delivered, "SHIPPED"), "DELIVERED");
  assert.equal(resolveSpxOrderStatus(delivered, "PARTIAL_RETURN"), "DELIVERED");
  // Chu partial don le, chua lay/giao/COD giam/hoan: khong du bang chung.
  assert.equal(
    resolveSpxOrderStatus(
      { allowPartialDelivery: true, statusText: "Partial delivery service" },
      "WAITING_SHIPPER"
    ),
    null
  );
});

test("trạng thái: giao một phần thật + COD giảm + phần còn lại hoàn", () => {
  const info = {
    allowPartialDelivery: true,
    pickupTime: 1700000000,
    deliveredTime: 1700003600,
    codAmount: 50000,
    originCodAmount: 96000,
    statusText: "Returning — Return to sender",
  };
  assert.equal(spxIndicatesPartialReturn(info), true);
  assert.equal(resolveSpxOrderStatus(info, "SHIPPED"), "PARTIAL_RETURN");
  assert.equal(resolveSpxOrderStatus(info, "PARTIAL_RETURN"), null);
  // Phan con lai da hoan ve shop: van la Hoan 1 phan, khong phai hoan toan bo.
  assert.equal(
    resolveSpxOrderStatus({ ...info, returnedTime: 1700007200 }, "SHIPPED"),
    "PARTIAL_RETURN"
  );
  // COD giam nhung chua co moc phan con lai hoan: chua chuyen trang thai.
  assert.equal(
    resolveSpxOrderStatus({ ...info, statusText: "Delivered — Delivered" }, "SHIPPED"),
    "DELIVERED"
  );
  // Hoan toan bo khong tick giao mot phan van la RETURNED.
  assert.equal(
    resolveSpxOrderStatus(
      { pickupTime: 1700000000, returnedTime: 1700007200 },
      "SHIPPED"
    ),
    "RETURNED"
  );
});

test("UI/route contracts: modal đẩy đơn + chi tiết đơn có lựa chọn, route có update-partial", () => {
  const orders = read("src/app/orders/page.tsx");
  assert.match(orders, /Giao một phần SPX/);
  assert.match(orders, /Không cho giao một phần/);
  assert.match(orders, /allowPartialDelivery: spxPartialDelivery/);
  const detail = read("src/components/modals/OrderPancakeDetailModal.tsx");
  assert.match(detail, /Giao một phần SPX — khách nhận một phần/);
  assert.match(detail, /Cập nhật giao một phần/);
  const route = read("src/app/api/spx/route.ts");
  assert.match(route, /update-partial/);
  assert.match(route, /spxCookieUpdatePartialDelivery/);
  assert.match(route, /spxIndicatesPartialReturn\(info\)/);
  assert.match(route, /removeFalsePartialReturnHistory/);
  const refresh = read("src/lib/spxTrackingRefresh.ts");
  assert.match(refresh, /spxIndicatesPartialReturn\(info\)/);
  assert.match(refresh, /removeFalsePartialReturnHistory/);
});
