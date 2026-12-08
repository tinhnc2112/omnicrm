// Label print address is separate from SPX pickup/warehouse address.
// Run: node --test scripts/spx-label-address.test.mjs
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

const { fillSpxLabelTemplate, SPX_LABEL_TEMPLATE_DEFAULT } = await import(
  "../src/lib/spxLabelTemplate.ts"
);
const { buildSpxOrderPayload } = await import("../src/lib/spxClient.ts");
const { buildWebCreatePayload } = await import("../src/lib/spxCookieClient.ts");

const labelAddress = "Thất Hùng, Kinh Môn, Hải Dương";
const spxPickupSender = {
  name: "Gia Vị Kinh Môn",
  phone: "0900000002",
  state: "Hải Dương",
  city: "Huyện Nam Sách",
  district: "Xã Nam Chính",
  detailAddress: "An Thượng",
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
const labelData = {
  printingCount: 1,
  printingTime: "22:13 08/12/2026",
  trackingBarcodeHtml: "SPXTEST",
  labelSenderAddress: labelAddress,
  warehousePhoneHidden: "09******02",
  shippingAddressHidden: "Địa chỉ khách thử",
  buyerPhoneHidden: "09******01",
  trackingQrHtml: "",
  sortCode: "TEST",
  totalProductQuantity: 1,
  productCustom: "<table></table>",
};

test("sample label prints exact configured label address only", () => {
  const html = fillSpxLabelTemplate(SPX_LABEL_TEMPLATE_DEFAULT, labelData);
  assert.match(html, /Thất Hùng, Kinh Môn, Hải Dương/);
  assert.doesNotMatch(html, /Đức Minh|An Thượng|Nam Chính|Nam Sách/);
});

test("legacy warehouse placeholder maps to label address", () => {
  const html = fillSpxLabelTemplate("{WAREHOUSE_ADDRESS}", labelData);
  assert.equal(html, labelAddress);
});

test("official and cookie payloads keep SPX pickup sender config", () => {
  const official = buildSpxOrderPayload(input, {
    userCode: "test",
    secretKey: "test",
    appId: "test",
    appSecret: "test",
    payer: "SHOP",
    sender: spxPickupSender,
  });
  assert.equal(official.sender_info.sender_detail_address, "An Thượng");
  assert.equal(official.sender_info.sender_district, "Xã Nam Chính");
  assert.equal(official.sender_info.sender_city, "Huyện Nam Sách");
  assert.equal(official.sender_info.sender_state, "Hải Dương");
  assert.doesNotMatch(JSON.stringify(official), /Thất Hùng|Đức Minh/);

  const cookie = buildWebCreatePayload(input, spxPickupSender);
  assert.match(cookie.sender_info.sender_detail_address, /An Thượng/);
  assert.match(cookie.sender_info.sender_city, /Nam Chính/);
  assert.doesNotMatch(JSON.stringify(cookie), /Thất Hùng|Đức Minh/);
});

test("active paths keep label and pickup addresses separate", () => {
  const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  assert.match(read("src/lib/spxLabelService.ts"), /loadSpxLabelSenderAddress/);
  assert.doesNotMatch(read("src/lib/spxLabelService.ts"), /order\.warehouse|resolveWarehouseSender/);
  assert.match(read("src/app/api/spx/route.ts"), /config\?\.sender/);
  assert.doesNotMatch(read("src/app/api/spx/route.ts"), /resolveWarehouseSender|warehouseSenderError/);
  assert.match(read("src/lib/spxLabelStorage.ts"), /spx_label_sender_address/);
  assert.match(read("src/app/settings/page.tsx"), /Địa chỉ in trên nhãn/);
  assert.match(read("src/components/modals/CarrierConfigModal.tsx"), /Địa chỉ kho\/lấy hàng SPX/);
});
