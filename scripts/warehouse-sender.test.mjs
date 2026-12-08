// Warehouse is the single source of truth for SPX sender/pickup address.
// Run: node --test scripts/warehouse-sender.test.mjs
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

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

const {
  composeWarehouseAddress,
  senderFromWarehouse,
  missingWarehouseSenderFields,
  warehouseSenderError,
} = await import("../src/lib/warehouseSender.ts");
const { fillSpxLabelTemplate, SPX_LABEL_TEMPLATE_DEFAULT } = await import(
  "../src/lib/spxLabelTemplate.ts"
);
const { buildSpxOrderPayload } = await import("../src/lib/spxClient.ts");
const { buildWebCreatePayload } = await import("../src/lib/spxCookieClient.ts");

const currentWarehouse = {
  id: "wh-test",
  name: "gia vị 1",
  code: "GV01",
  phone: "0900000000",
  province: "",
  district: "",
  ward: "",
  detailAddress: "Đức Minh, Tp Hải Dương",
  isDefault: true,
};

const structuredWarehouse = {
  ...currentWarehouse,
  detailAddress: "Đức Minh",
  ward: "Phường Đức Minh",
  district: "Thành phố Hải Dương",
  province: "Hải Dương",
};

const input = {
  orderCode: "TEST",
  customerName: "Khách thử",
  customerPhone: "0900000001",
  deliverState: "Hải Phòng",
  deliverCity: "Quận Ngô Quyền",
  deliverDistrict: "Phường Vạn Mỹ",
  deliverDetail: "Số 1",
  items: [{ name: "Bột tỏi", weightGrams: 100, price: 46000, quantity: 1 }],
  totalWeightGrams: 100,
  codAmount: 46000,
  isCod: true,
};

test("current GV01 detail-only address prints exactly and reports structured gaps", () => {
  const sender = senderFromWarehouse(currentWarehouse, {
    name: "Gia Vị Kinh Môn",
    phone: "0900000002",
  });
  assert.equal(composeWarehouseAddress(currentWarehouse), "Đức Minh, Tp Hải Dương");
  assert.equal(sender.addressText, "Đức Minh, Tp Hải Dương");
  assert.equal(sender.phone, "0900000000");
  assert.deepEqual(missingWarehouseSenderFields(sender), [
    "phường/xã của kho",
    "quận/huyện của kho",
    "tỉnh/thành phố của kho",
  ]);
  assert.match(warehouseSenderError(sender), /kho GV01/);
  assert.doesNotMatch(sender.addressText, /An Thượng|Nam Chính|Nam Sách/);
});

test("label template uses warehouse address, never legacy carrier address", () => {
  const sender = senderFromWarehouse(currentWarehouse, { name: "Gia Vị Kinh Môn" });
  const html = fillSpxLabelTemplate(SPX_LABEL_TEMPLATE_DEFAULT, {
    printingCount: 1,
    printingTime: "21:55 08/12/2026",
    trackingBarcodeHtml: "SPXTEST",
    warehouseAddress: sender.addressText,
    warehousePhoneHidden: "09******00",
    shippingAddressHidden: "Địa chỉ khách thử",
    buyerPhoneHidden: "09******01",
    trackingQrHtml: "",
    sortCode: "TEST",
    totalProductQuantity: 1,
    productCustom: "<table></table>",
  });
  assert.match(html, /Đức Minh, Tp Hải Dương/);
  assert.doesNotMatch(html, /An Thượng|Nam Chính|Nam Sách/);
});

test("official and cookie SPX payloads use structured warehouse sender", () => {
  const sender = senderFromWarehouse(structuredWarehouse, {
    name: "Gia Vị Kinh Môn",
  });
  assert.equal(warehouseSenderError(sender), null);

  const official = buildSpxOrderPayload(input, {
    userCode: "test",
    secretKey: "test",
    appId: "test",
    appSecret: "test",
    payer: "SHOP",
    sender,
  });
  assert.equal(official.sender_info.sender_detail_address, "Đức Minh");
  assert.equal(official.sender_info.sender_district, "Phường Đức Minh");
  assert.equal(official.sender_info.sender_city, "Thành phố Hải Dương");
  assert.equal(official.sender_info.sender_state, "Hải Dương");
  assert.equal(official.return_info.return_detail_address, "Đức Minh");

  const cookie = buildWebCreatePayload(input, sender);
  assert.equal(cookie.sender_info.sender_detail_address, "Đức Minh, Thành phố Hải Dương");
  assert.equal(cookie.sender_info.sender_city, "Phường Đức Minh");
  assert.equal(cookie.sender_info.sender_state, "Thành phố Hải Phòng");
  assert.doesNotMatch(JSON.stringify(cookie), /An Thượng|Nam Chính|Nam Sách/);
});

test("legacy sender address hardcode/fallback is removed from active paths", () => {
  const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  for (const file of [
    "src/lib/spxLabelService.ts",
    "src/lib/spxConfig.ts",
    "src/app/api/spx/route.ts",
    "src/components/modals/CarrierConfigModal.tsx",
  ]) {
    assert.doesNotMatch(read(file), /An Thượng|Nam Chính|Nam Sách/, file);
  }
  assert.match(read("src/lib/spxLabelService.ts"), /order\.warehouse/);
  assert.match(read("src/app/api/spx/route\.ts"), /resolveWarehouseSender\(order\?\.warehouseId/);
});
