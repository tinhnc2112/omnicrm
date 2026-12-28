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
          return next(url, {
            ...context,
            importAttributes: { type: "json" },
          });
        }
        return next(url, context);
      }
    `)
);

const { fillSpxLabelTemplate, SPX_LABEL_TEMPLATE_DEFAULT, labelProductDisplayName } = await import(
  "../src/lib/spxLabelTemplate.ts"
);
const { buildSpxOrderPayload } = await import("../src/lib/spxClient.ts");
const {
  buildWebCreatePayload,
  buildSpxDeliverFallbackPayload,
  isUnsupportedCodDeliverAddressError,
  isSpxLegacyAddressFallbackError,
  findExactSpxAddressId,
  findContainedSpxAddressId,
} = await import("../src/lib/spxCookieClient.ts");
const { resolveCarrierAddress } = await import(
  "../src/lib/orderShippingValidation.ts"
);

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
  assert.equal(
    official.sender_info.sender_detail_address,
    "An Thượng, Xã Nam Chính, Huyện Nam Sách, Hải Dương"
  );
  assert.equal(official.sender_info.sender_district, "Xã Nam Chính");
  assert.equal(official.sender_info.sender_city, "Huyện Nam Sách");
  assert.equal(official.sender_info.sender_state, "Hải Dương");
  assert.doesNotMatch(JSON.stringify(official), /Thất Hùng|Đức Minh/);

  const cookie = buildWebCreatePayload(input, spxPickupSender);
  assert.equal(cookie.sender_info.sender_state, "Hải Dương");
  assert.equal(cookie.sender_info.sender_city, "Huyện Nam Sách");
  assert.equal(cookie.sender_info.sender_district, "Xã Nam Chính");
  assert.equal(
    cookie.sender_info.sender_detail_address,
    "An Thượng, Xã Nam Chính, Huyện Nam Sách, Hải Dương"
  );
  assert.equal(cookie.sender_info.sender_address_version, 0);
  assert.doesNotMatch(JSON.stringify(cookie), /Thất Hùng|Đức Minh/);
});

test("active paths keep label and pickup addresses separate", () => {
  const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  assert.match(read("src/lib/spxLabelService.ts"), /loadSpxLabelSenderAddress/);
  assert.match(read("src/lib/spxLabelService.ts"), /senderAddressMode === "warehouse"/);
  assert.match(read("src/lib/spxLabelService.ts"), /warehouseLabelAddress\(order\?\.warehouse\)/);
  assert.doesNotMatch(read("src/lib/spxLabelService.ts"), /resolveWarehouseSender/);
  assert.match(read("src/app/api/spx/route.ts"), /config\?\.sender/);
  assert.doesNotMatch(read("src/app/api/spx/route.ts"), /resolveWarehouseSender|warehouseSenderError/);
  assert.match(read("src/lib/spxLabelStorage.ts"), /spx_label_sender_address/);
  assert.match(read("src/app/settings/page.tsx"), /Địa chỉ in trên nhãn/);
  assert.match(read("src/components/modals/CarrierConfigModal.tsx"), /Địa chỉ kho\/lấy hàng SPX/);
});


test("cookie payload keeps legacy recipient address and uses new ids only for routing", () => {
  const cases = [
    {
      input: {
        ...input,
        deliverState: "Hưng Yên",
        deliverCity: "Huyện Yên Mỹ",
        deliverDistrict: "Xã Trung Hưng",
        deliverDetail: "Thôn Đạo Khê",
      },
      resolvedDeliver: {
        addressId: "route-hung-yen",
        state: "Tỉnh Hưng Yên",
        stateLocationId: 6100016,
        city: "Xã Yên Mỹ",
        cityLocationId: 6101111,
        detailAddress: "Thôn Đạo Khê, Xã Trung Hưng, Huyện Yên Mỹ, Hưng Yên",
        displayAddress: {
          state: "Hưng Yên",
          city: "Huyện Yên Mỹ",
          district: "Xã Trung Hưng",
          detailAddress: "Thôn Đạo Khê, Xã Trung Hưng, Huyện Yên Mỹ, Hưng Yên",
          addressVersion: 0,
        },
        phone: "84900000001",
        addressUncertainTag: 0,
      },
      expected: {
        state: "Hưng Yên",
        city: "Huyện Yên Mỹ",
        district: "Xã Trung Hưng",
        detail: "Thôn Đạo Khê, Xã Trung Hưng, Huyện Yên Mỹ, Hưng Yên",
      },
      forbidden: /Cần Thơ|Cờ Đỏ|Xã Yên Mỹ/,
    },
    {
      input: {
        ...input,
        deliverState: "Hậu Giang",
        deliverCity: "Huyện Phụng Hiệp",
        deliverDistrict: "Xã Long Thạnh",
        deliverDetail: "Ấp Long Hòa A1",
      },
      resolvedDeliver: {
        addressId: "route-can-tho",
        state: "Thành phố Cần Thơ",
        stateLocationId: 6100017,
        city: "Xã Thạnh Hòa",
        cityLocationId: 6100439,
        detailAddress: "Ấp Long Hòa A1, Xã Long Thạnh, Huyện Phụng Hiệp, Hậu Giang",
        displayAddress: {
          state: "Hậu Giang",
          city: "Huyện Phụng Hiệp",
          district: "Xã Long Thạnh",
          detailAddress: "Ấp Long Hòa A1, Xã Long Thạnh, Huyện Phụng Hiệp, Hậu Giang",
          addressVersion: 0,
        },
        phone: "84900000001",
        addressUncertainTag: 0,
      },
      expected: {
        state: "Hậu Giang",
        city: "Huyện Phụng Hiệp",
        district: "Xã Long Thạnh",
        detail: "Ấp Long Hòa A1, Xã Long Thạnh, Huyện Phụng Hiệp, Hậu Giang",
      },
      forbidden: /Cần Thơ|Thạnh Hòa|An Giang/,
    },
  ];
  const resolvedSender = {
    addressId: "route-sender",
    state: "Thành phố Hải Phòng",
    stateLocationId: 6100028,
    city: "Xã Trần Phú",
    cityLocationId: 6100445,
    detailAddress: "An Thượng, Xã Nam Chính, Huyện Nam Sách, Hải Dương",
    displayAddress: {
      state: "Hải Dương",
      city: "Huyện Nam Sách",
      district: "Xã Nam Chính",
      detailAddress: "An Thượng, Xã Nam Chính, Huyện Nam Sách, Hải Dương",
      addressVersion: 0,
    },
    phone: "84900000002",
    addressUncertainTag: 0,
  };
  for (const c of cases) {
    const payload = buildWebCreatePayload(c.input, spxPickupSender, undefined, {
      sender: resolvedSender,
      deliver: c.resolvedDeliver,
    });
    assert.equal(payload.deliver_info.deliver_state, c.expected.state);
    assert.equal(payload.deliver_info.deliver_city, c.expected.city);
    assert.equal(payload.deliver_info.deliver_district, c.expected.district);
    assert.equal(payload.deliver_info.deliver_detail_address, c.expected.detail);
    assert.equal(payload.deliver_info.deliver_address_version, 0);
    assert.equal(payload.deliver_info.deliver_state_location_id, c.resolvedDeliver.stateLocationId);
    assert.equal(payload.deliver_info.deliver_city_location_id, c.resolvedDeliver.cityLocationId);
    assert.equal(payload.deliver_info.deliver_address_id, c.resolvedDeliver.addressId);
    assert.doesNotMatch(JSON.stringify(payload.deliver_info), c.forbidden);
  }
});


test("new Ho Chi Minh address ignores stale Tan Uyen district", () => {
  assert.deepEqual(
    resolveCarrierAddress({
      province: "Thành phố Hồ Chí Minh",
      district: "Thành phố Tân Uyên",
      ward: "Phường Bình Cơ",
      detailAddress: "Số 148/C, tổ 3, khu phố 1",
    }),
    {
      era: "new",
      addressVersion: 2,
      state: "Thành phố Hồ Chí Minh",
      city: "",
      district: "Phường Bình Cơ",
      detail: "Số 148/C, tổ 3, khu phố 1",
      originalAddress:
        "Số 148/C, tổ 3, khu phố 1, Phường Bình Cơ, Thành phố Hồ Chí Minh",
    }
  );
});

test("valid old 3-level address stays old even if ward name exists in new 2-level map", () => {
  // Xa Ngoc Hoi existed under Huyen Thanh Tri (old 3-level) and is also
  // a new 2-level commune of Ha Noi. When the entered triple is a valid
  // old address, the model must stay old/address_version 0; only the
  // SPX routing fields may fall back to 2-level, detail stays entered.
  const carrier = resolveCarrierAddress({
    province: "TP. Hà Nội",
    district: "Huyện Thanh Trì",
    ward: "Xã Ngọc Hồi",
    detailAddress: "Đội 9",
    fullAddress: "Đội 9, Xã Ngọc Hồi, Huyện Thanh Trì, TP. Hà Nội",
  });
  assert.equal(carrier.era, "old");
  assert.equal(carrier.addressVersion, 0);
  assert.equal(carrier.city, "Huyện Thanh Trì");
  assert.equal(carrier.district, "Xã Ngọc Hồi");
  assert.equal(
    carrier.originalAddress,
    "Đội 9, Xã Ngọc Hồi, Huyện Thanh Trì, TP. Hà Nội"
  );
  // Order 0159 entered address itself is old 3-level.
  const daiAng = resolveCarrierAddress({
    province: "TP. Hà Nội",
    district: "Huyện Thanh Trì",
    ward: "Xã Đại áng",
    detailAddress: "Đội 9",
    fullAddress: "Đội 9, Xã Đại áng, Huyện Thanh Trì, TP. Hà Nội",
  });
  assert.equal(daiAng.era, "old");
  assert.equal(daiAng.addressVersion, 0);
  assert.equal(daiAng.city, "Huyện Thanh Trì");
  assert.equal(daiAng.district, "Xã Đại áng");
});

test("SPX 120023 fallback keeps legacy detail and changes routing fields only", () => {
  const payload = {
    deliver_info: {
      deliver_state: "Bình Dương",
      deliver_city: "Thành phố Tân Uyên",
      deliver_district: "Phường Hội Nghĩa",
      deliver_detail_address:
        "Số 148/C, tổ 3, khu phố 1, Phường Hội Nghĩa, Thành phố Tân Uyên, Bình Dương",
      deliver_address_version: 0,
    },
  };
  const fallback = buildSpxDeliverFallbackPayload(payload, {
    province: "Thành phố Hồ Chí Minh",
    ward: "Phường Bình Cơ",
    converted: true,
  });
  assert.equal(fallback.deliver_info.deliver_state, "Thành phố Hồ Chí Minh");
  assert.equal(fallback.deliver_info.deliver_city, "Phường Bình Cơ");
  assert.equal("deliver_district" in fallback.deliver_info, false);
  assert.equal(
    fallback.deliver_info.deliver_detail_address,
    payload.deliver_info.deliver_detail_address
  );
  assert.equal(fallback.deliver_info.deliver_address_version, 2);
  assert.equal(
    isUnsupportedCodDeliverAddressError({
      retcode: 120023,
      message: "NotSupportCodDeliverAddressErrorCode",
    }),
    true
  );
  // Message alone (no definite retcode) must not trigger the fallback.
  assert.equal(
    isUnsupportedCodDeliverAddressError({
      message: "NotSupportCodDeliverAddressErrorCode",
    }),
    false
  );
});


test("SPX item names distinguish 100g/200g variants of one product", () => {
  const route = fs.readFileSync(
    new URL("../src/app/api/spx/route.ts", import.meta.url),
    "utf8"
  );
  // HANH 100g + HANH 200g must not reach SPX as two "HANH" items
  // (retcode 20712 Duplicated item name is not allowed).
  assert.match(route, /\$\{baseName\} \$\{weightGrams\}g/);
  assert.match(route, /sku = String\(it\.sku/);
  const cookie = fs.readFileSync(
    new URL("../src/lib/spxCookieClient.ts", import.meta.url),
    "utf8"
  );
  assert.match(cookie, /item_code: it\.sku/);
});

test("address_id reuse accepts unique token-contained detail, never So 1 vs So 10", () => {
  const expected = {
    phone: "0900000001",
    detailAddress:
      "Số 25 đường Học Lạc, Phường 14, Quận 5, TP. Hồ Chí Minh",
    state: "Thành phố Hồ Chí Minh",
    city: "Phường Chợ Lớn",
    type: 2,
  };
  const row = {
    address_id: "addr-9",
    id: 9,
    type: 2,
    contact_phone: "84900000001",
    province: "Thành phố Hồ Chí Minh",
    district: "Phường Chợ Lớn",
    detail: "Số 25 đường Học Lạc",
  };
  // Ordinary find-before-save reuse is exact-only.
  assert.equal(findExactSpxAddressId([row], expected), null);
  // Token-contained reuse is only the SPX 30010 already-exists fallback.
  assert.deepEqual(findContainedSpxAddressId([row], expected), {
    addressId: "addr-9",
    addressPkId: 9,
  });
  assert.equal(
    findContainedSpxAddressId(
      [{ ...row, detail: "Số 250 đường Học Lạc" }],
      expected
    ),
    null
  );
  // Two different contained records are ambiguous: never guess.
  assert.equal(
    findContainedSpxAddressId(
      [row, { ...row, address_id: "addr-10", id: 10 }],
      expected
    ),
    null
  );
});

test("legacy address fallback also covers definite 2501 location not found", () => {
  assert.equal(isSpxLegacyAddressFallbackError({ retcode: 120023 }), true);
  assert.equal(isSpxLegacyAddressFallbackError({ retcode: 2501 }), true);
  assert.equal(
    isSpxLegacyAddressFallbackError({ retcode: 2501, uncertain: true }),
    false
  );
  assert.equal(isSpxLegacyAddressFallbackError({ retcode: 20712 }), false);
});


test("label prints HANH as HA only; SPX item name stays full", () => {
  assert.equal(labelProductDisplayName("HANH"), "HA");
  assert.equal(labelProductDisplayName("Hanh"), "HA");
  assert.equal(labelProductDisplayName("HANH (Hộp 100g)"), "HA");
  assert.equal(labelProductDisplayName("Hàng hóa", "HANH-200"), "HA");
  assert.equal(labelProductDisplayName("TOI"), "TOI");
  assert.equal(labelProductDisplayName("GUNG"), "GUNG");
  const service = fs.readFileSync(
    new URL("../src/lib/spxLabelService.ts", import.meta.url),
    "utf8"
  );
  assert.match(service, /labelProductDisplayName\(baseProductName\(it\.name\), it\.sku\)/);
  // Payload SPX không qua mapping tem: vẫn HANH 100g/HANH 200g.
  const route = fs.readFileSync(
    new URL("../src/app/api/spx/route.ts", import.meta.url),
    "utf8"
  );
  assert.doesNotMatch(route, /labelProductDisplayName/);
  assert.match(route, /\$\{baseName\} \$\{weightGrams\}g/);
});


test("label sender address choice defaults shop and warehouse address is full", async () => {
  const {
    normalizeSpxLabelSenderAddressMode,
    warehouseLabelAddress,
  } = await import("../src/lib/spxLabelQueries.ts");
  assert.equal(normalizeSpxLabelSenderAddressMode(undefined), "shop");
  assert.equal(normalizeSpxLabelSenderAddressMode("invalid"), "shop");
  assert.equal(normalizeSpxLabelSenderAddressMode("warehouse"), "warehouse");
  assert.equal(
    warehouseLabelAddress({
      detailAddress: "An Thượng",
      ward: "Xã Nam Chính",
      district: "Huyện Nam Sách",
      province: "Hải Dương",
    }),
    "An Thượng, Xã Nam Chính, Huyện Nam Sách, Hải Dương"
  );
  assert.equal(
    warehouseLabelAddress({
      address: "Đức Minh",
      ward: "Đức Minh",
      district: "Kinh Môn",
      province: "Hải Dương",
    }),
    "Đức Minh, Kinh Môn, Hải Dương"
  );

  const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  const modal = read("src/components/modals/SpxLabelPrintModal.tsx");
  assert.match(modal, /Địa chỉ shop in trên nhãn/);
  assert.match(modal, /Thất Hùng, Kinh Môn/);
  assert.match(modal, /Địa chỉ kho/);
  assert.match(modal, /senderAddressMode,/);
  assert.match(modal, /omnicrm-spx-label-sender-address-mode/);
  assert.match(read("src/app/api/orders/spx-labels/route.ts"), /body\?\.senderAddressMode/);
  assert.match(
    read("src/app/api/orders/[orderId]/spx-label/route.ts"),
    /searchParams\.get\("senderAddressMode"\)/
  );
});
