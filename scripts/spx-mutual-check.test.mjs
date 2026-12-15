// Đồng kiểm SPX (allow_mutual_check). Run:
//   node --test scripts/spx-mutual-check.test.mjs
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
  parseSpxMutualCheckChoice,
  resolveSpxMutualCheck,
  extractSpxMutualCheckFee,
  mergeSpxMutualCheckMarker,
  parseSpxMutualCheckMarker,
  preserveSpxMutualCheckMarker,
} = await import("../src/lib/spxMutualCheck.ts");
const { buildSpxOrderPayload, buildSpxUpdateV2Payload } = await import(
  "../src/lib/spxClient.ts"
);
const { buildWebCreatePayload, buildVoucherOrderInfo, mergeSpxFeeIntoPayload } =
  await import("../src/lib/spxCookieClient.ts");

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
  items: [{ name: "HANH 100g", sku: "HANH", weightGrams: 100, price: 50000, quantity: 1 }],
  totalWeightGrams: 100,
  codAmount: 50000,
  isCod: true,
};

test("cookie payload (batch_check + batch_create dùng chung): mặc định đồng kiểm BẬT, thử hàng TẮT", () => {
  const payload = buildWebCreatePayload(input, sender, 1700000000);
  assert.equal(payload.fulfillment_info.allow_mutual_check, 1);
  assert.equal(payload.fulfillment_info.allow_try_on, 0);
  // list_voucher/check_voucher phải thấy cùng lựa chọn.
  const voucherInfo = buildVoucherOrderInfo(payload);
  assert.equal(voucherInfo.allow_mutual_check, 1);
  assert.equal(voucherInfo.allow_try_on, 0);
});

test("cookie payload: tắt rõ ràng thì allow_mutual_check=0", () => {
  const payload = buildWebCreatePayload(
    { ...input, allowMutualCheck: false },
    sender,
    1700000000
  );
  assert.equal(payload.fulfillment_info.allow_mutual_check, 0);
  assert.equal(payload.fulfillment_info.allow_try_on, 0);
  assert.equal(buildVoucherOrderInfo(payload).allow_mutual_check, 0);
});

test("official payload: mặc định BẬT, tắt rõ ràng thì 0, thử hàng luôn 0", () => {
  const config = { sender, payer: "SHOP" };
  const on = buildSpxOrderPayload(input, config, 1700000000);
  assert.equal(on.fulfillment_info.allow_mutual_check, 1);
  assert.equal(on.fulfillment_info.allow_try_on, 0);
  const off = buildSpxOrderPayload(
    { ...input, allowMutualCheck: false },
    config,
    1700000000
  );
  assert.equal(off.fulfillment_info.allow_mutual_check, 0);
  assert.equal(off.fulfillment_info.allow_try_on, 0);
});

test("official update V2: giữ lựa chọn đã ghi, không tự bật cho vận đơn cũ", () => {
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
    parcelWeightKg: 0.1,
    parcelItemName: "HANH 100g",
    parcelItemQuantity: 1,
    paymentRole: 1,
    codCollection: 1,
    codAmount: 50000,
    pickupTime: 1700000000,
  };
  assert.equal(buildSpxUpdateV2Payload(base).allow_mutual_check, 0);
  assert.equal(
    buildSpxUpdateV2Payload({ ...base, allowMutualCheck: true }).allow_mutual_check,
    1
  );
  assert.equal(
    buildSpxUpdateV2Payload({ ...base, allowMutualCheck: true }).allow_try_on,
    0
  );
});

test("batch_check mô phỏng: phí mutual_check_service_fee được gộp vào payload tạo và đọc lại đúng", () => {
  const payload = buildWebCreatePayload(input, sender, 1700000000);
  // Khối phí như batch_check_order trả về khi đồng kiểm có tính phí.
  const feeBlock = {
    estimated_shipping_fee: 18000,
    basic_shipping_fee: 15000,
    mutual_check_service_fee: 3000,
    try_on_service_fee: 0,
  };
  const merged = mergeSpxFeeIntoPayload(payload, feeBlock);
  assert.equal(merged.fulfillment_info.allow_mutual_check, 1);
  assert.equal(merged.mutual_check_service_fee, 3000);
  assert.equal(extractSpxMutualCheckFee(feeBlock), 3000);
  // SPX không trả trường phí thì không bịa số.
  assert.equal(extractSpxMutualCheckFee({ estimated_shipping_fee: 15000 }), undefined);
  assert.equal(extractSpxMutualCheckFee({ mutual_check_service_fee: 0 }), 0);
  assert.equal(extractSpxMutualCheckFee(null), undefined);
});

test("validate server: chỉ boolean, thử hàng bị từ chối rõ ràng", () => {
  assert.deepEqual(parseSpxMutualCheckChoice({}), { ok: true, value: undefined });
  assert.deepEqual(parseSpxMutualCheckChoice({ allowMutualCheck: true }), {
    ok: true,
    value: true,
  });
  assert.deepEqual(parseSpxMutualCheckChoice({ allowMutualCheck: false }), {
    ok: true,
    value: false,
  });
  assert.equal(parseSpxMutualCheckChoice({ allowMutualCheck: "true" }).ok, false);
  assert.equal(parseSpxMutualCheckChoice({ allowMutualCheck: 1 }).ok, false);
  assert.equal(
    parseSpxMutualCheckChoice({ allowMutualCheck: true, allow_mutual_check: false }).ok,
    false
  );
  const tryOn = parseSpxMutualCheckChoice({ allowMutualCheck: true, allowTryOn: true });
  assert.equal(tryOn.ok, false);
  assert.match(tryOn.error, /Thử hàng/);
  assert.equal(parseSpxMutualCheckChoice({ allow_try_on: 1 }).ok, false);
  assert.deepEqual(parseSpxMutualCheckChoice({ allowTryOn: false }), {
    ok: true,
    value: undefined,
  });
});

test("resolve: lựa chọn gửi lên > đã ghi trên đơn > mặc định của action", () => {
  assert.equal(resolveSpxMutualCheck(false, true, true), false);
  assert.equal(resolveSpxMutualCheck(undefined, false, true), false);
  assert.equal(resolveSpxMutualCheck(undefined, undefined, true), true);
  // Sửa vận đơn đã tạo: đơn cũ chưa ghi lựa chọn thì giữ tắt.
  assert.equal(resolveSpxMutualCheck(undefined, undefined, false), false);
});

test("marker ghi trên đơn: ghi, đọc lại, cập nhật và không bị ghi đè mất", () => {
  const note = mergeSpxMutualCheckMarker("Lấy hàng chiều nay", true, 3000);
  assert.match(note, /Lấy hàng chiều nay/);
  assert.deepEqual(parseSpxMutualCheckMarker(note), {
    allowMutualCheck: true,
    mutualCheckFee: 3000,
  });
  const off = mergeSpxMutualCheckMarker(note, false);
  assert.deepEqual(parseSpxMutualCheckMarker(off), { allowMutualCheck: false });
  assert.equal((off.match(/SPX đồng kiểm/g) || []).length, 1);
  // PATCH ghi chú ĐVVC sau khi tạo vận đơn không xóa marker.
  const preserved = preserveSpxMutualCheckMarker(note, "Đơn vị vận chuyển lấy hàng trong chiều nay");
  assert.deepEqual(parseSpxMutualCheckMarker(preserved), {
    allowMutualCheck: true,
    mutualCheckFee: 3000,
  });
  assert.equal(parseSpxMutualCheckMarker("ghi chú thường"), undefined);
  assert.equal(parseSpxMutualCheckMarker(null), undefined);
});

test("source contract: modal mặc định bật, không còn lựa chọn thử hàng, server nối đủ hai đường", () => {
  const ordersPage = read("src/app/orders/page.tsx");
  assert.match(ordersPage, /Cho khách xem hàng, không cho thử/);
  assert.match(ordersPage, /Tắt đồng kiểm/);
  assert.doesNotMatch(ordersPage, /Cho khách thử hàng/);
  assert.match(ordersPage, /allowMutualCheck: spxMutualCheck/);
  // Anh yêu cầu bỏ nhãn Đồng kiểm khỏi danh sách đơn cho đỡ rối mắt;
  // chức năng/checkbox ở modal đẩy đơn vẫn giữ nguyên.
  assert.doesNotMatch(ordersPage, /text-emerald-700">Đồng kiểm</);

  const store = read("src/stores/useCrmStore.ts");
  assert.match(store, /allowMutualCheck: opts\?\.allowMutualCheck !== false/);

  const route = read("src/app/api/spx/route.ts");
  // cookie fee + cookie create + official fee + official create + update
  assert.equal((route.match(/mutualCheckForRequest\(body, order, true\)/g) || []).length, 4);
  assert.equal((route.match(/mutualCheckForRequest\(body, order, false\)/g) || []).length, 1);
  assert.match(route, /mergeSpxMutualCheckMarker/);

  const detail = read("src/components/modals/OrderPancakeDetailModal.tsx");
  assert.match(detail, /Đồng kiểm SPX — cho khách xem hàng, không cho thử/);
  // Vận đơn đã có mã thì khóa lựa chọn (không sửa vận đơn đang đi từ UI).
  assert.match(detail, /disabled=\{!!carrierTrackingCode \|\| !!spxBusy\}/);
});
