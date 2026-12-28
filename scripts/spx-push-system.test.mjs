// Whole-system SPX push/address regression tests.
// Pure logic + source contracts; no DB/network/real shipments.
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
const { parseVietnameseAddress } = await import("../src/lib/vietnameseAddressParser.ts");
const {
  resolveCarrierAddress,
  validateOrderForCarrier,
  repairStructuredAddressFields,
} = await import("../src/lib/orderShippingValidation.ts");
const {
  convertLegacyAddress,
  AmbiguousLegacyAddressError,
  splitLegacyAddressCandidates,
  splitLegacyAddressDetailRoute,
  legacyDistrictRouteCandidates,
  matchSplitLegacyAddressCandidate,
  sameAddressUnitName,
  tokenContainsAddressPhrase,
} = await import("../src/lib/vietnamAddressConversion.ts");
const {
  buildWebCreatePayload,
  buildSpxAddressSearchBodies,
  findExactSpxAddressId,
  findContainedSpxAddressId,
  isVoucherError,
  isSpxLegacyAddressFallbackError,
  parseSpxCreateResponse,
  uniqueSpxCustomerReference,
} = await import("../src/lib/spxCookieClient.ts");
const {
  buildSpxOrderPayload,
  buildSpxUpdateV2Payload,
  validateSpxOfficialRouteAddress,
} = await import("../src/lib/spxClient.ts");
const {
  classifySpxPushError,
  validateSpxCodAmount,
  scrubSpxPushMessage,
} = await import("../src/lib/spxPushErrors.ts");
const { findSpxListMatchResult, normalizeAddressPatch } = await import(
  "../src/lib/orderApi.ts"
);
const { buildFullAddress } = await import(
  "../src/components/orders/addressPickerValue.ts"
);

const sender = {
  name: "Gia Vị Kinh Môn",
  phone: "0900000009",
  state: "Hải Dương",
  city: "Huyện Nam Sách",
  district: "Xã Nam Chính",
  detailAddress: "An Thượng",
};

test("parser keeps Cát Bà and original address text verbatim", () => {
  const entered =
    "Số 66 đường 1/4, Thị trấn Cát Bà, Huyện Cát Hải, TP. Hải Phòng";
  const parsed = parseVietnameseAddress(entered);
  assert.ok(parsed);
  assert.match(parsed.ward, /Cát Bà/);
  assert.match(parsed.district, /Cát Hải/);
  assert.equal(parsed.addressText, entered);
  assert.equal(parsed.fullText, entered);

  const noAccent = parseVietnameseAddress(
    "So 66 duong 1/4, Thi tran Cat Ba, Huyen Cat Hai, TP Hai Phong"
  );
  assert.ok(noAccent);
  assert.match(noAccent.ward, /Cát Bà|Cat Ba/);
});

test("stored truncated Cát Bà fields are repaired from entered detail", () => {
  const repaired = repairStructuredAddressFields({
    detail: "Số 66 đường 1/4, Bà",
    ward: "Thị trấn Cát",
    district: "Huyện Cát Hải",
    province: "TP. Hải Phòng",
    fullAddress:
      "Số 66 đường 1/4, Thị trấn Cát Bà, Huyện Cát Hải, TP. Hải Phòng",
  });
  assert.match(repaired.ward, /Cát Bà/);
  assert.match(repaired.originalAddress, /Thị trấn Cát Bà/);

  const carrier = resolveCarrierAddress({
    customerPhone: "0900000001",
    address: "Số 66 đường 1/4, Bà",
    ward: "Thị trấn Cát",
    district: "Huyện Cát Hải",
    province: "TP. Hải Phòng",
    fullAddress:
      "Số 66 đường 1/4, Thị trấn Cát Bà, Huyện Cát Hải, TP. Hải Phòng",
    items: [{ quantity: 1 }],
  });
  assert.ok(carrier);
  assert.match(carrier.district, /Cát Bà/);
  assert.match(carrier.originalAddress, /Số 66 đường 1\/4, Thị trấn Cát Bà/);
});

test("interim 2025 districts (Hue Phu Xuan, Chu) and hyphenated Phan Rang convert", () => {
  // Don 0158: Quan Phu Xuan exists in the picker but the legacy map
  // records old Hue-city wards under Thuan Hoa.
  assert.deepEqual(
    convertLegacyAddress({
      province: "TP. Huế",
      district: "Quận Phú Xuân",
      ward: "Phường Đông Ba",
    }),
    { province: "Thành phố Huế", ward: "Phường Phú Xuân", converted: true }
  );
  assert.deepEqual(
    convertLegacyAddress({
      province: "Thành phố Huế",
      district: "Quận Thuận Hóa",
      ward: "Phường Phú Hội",
    }),
    { province: "Thành phố Huế", ward: "Phường Thuận Hóa", converted: true }
  );
  // Thi xa Chu was split out of Luc Ngan; Phuong Son also exists in
  // Luc Nam with a different target, so the district must decide.
  assert.deepEqual(
    convertLegacyAddress({
      province: "Bắc Giang",
      district: "Thị xã Chũ",
      ward: "Phường Phượng Sơn",
    }),
    { province: "Tỉnh Bắc Ninh", ward: "Phường Phượng Sơn", converted: true }
  );
  // Entered with spaces, legacy-map key uses a hyphen.
  assert.deepEqual(
    convertLegacyAddress({
      province: "Ninh Thuận",
      district: "Thành phố Phan Rang - Tháp Chàm",
      ward: "Phường Mỹ Hương",
    }),
    { province: "Tỉnh Khánh Hòa", ward: "Phường Phan Rang", converted: true }
  );
  // A ward that is not in the interim district still blocks.
  assert.throws(
    () =>
      convertLegacyAddress({
        province: "TP. Huế",
        district: "Quận Phú Xuân",
        ward: "Phường Không Có",
      }),
    AmbiguousLegacyAddressError
  );
});

test("full entered detail wins over wrong split fields", () => {
  const entered =
    "Ấp Long Hòa A1, xã Long Thạnh, huyện Phụng Hiệp, tỉnh Hậu Giang";
  const carrier = resolveCarrierAddress({
    customerPhone: "0900000001",
    address: entered,
    ward: "Xã Long Thạnh",
    district: "Huyện Thủ Thừa",
    province: "Tỉnh Long An",
    fullAddress: entered,
    items: [{ quantity: 1 }],
  });
  assert.ok(carrier);
  assert.equal(carrier.originalAddress, entered);
  assert.match(carrier.city, /Phụng Hiệp/);
  assert.match(carrier.state, /Hậu Giang/);
});

test("new 2-level, old province+ward, and district+detail addresses pass gate", () => {
  const base = { customerPhone: "0900000001", items: [{ quantity: 1 }] };
  assert.ok(
    resolveCarrierAddress({
      ...base,
      address: "Số 148/C tổ 3 khu phố 1",
      ward: "Phường Bình Cơ",
      district: "",
      province: "TP. Hồ Chí Minh",
      fullAddress:
        "Số 148/C tổ 3 khu phố 1, Phường Bình Cơ, TP. Hồ Chí Minh",
    })
  );
  assert.ok(
    resolveCarrierAddress({
      ...base,
      address: "Ấp Long Hòa A1",
      ward: "Xã Long Thạnh",
      district: "",
      province: "Tỉnh Hậu Giang",
      fullAddress: "Ấp Long Hòa A1, Xã Long Thạnh, Tỉnh Hậu Giang",
    })
  );
  assert.ok(
    resolveCarrierAddress({
      ...base,
      address: "Số 66 đường 1/4",
      ward: "",
      district: "Huyện Cát Hải",
      province: "TP. Hải Phòng",
      fullAddress: "Số 66 đường 1/4, Huyện Cát Hải, TP. Hải Phòng",
    })
  );
});

test("same-named ward conversion keeps old district/province context", () => {
  assert.deepEqual(
    convertLegacyAddress({
      province: "Hậu Giang",
      district: "Huyện Phụng Hiệp",
      ward: "Xã Long Thạnh",
    }),
    { province: "Thành phố Cần Thơ", ward: "Xã Thạnh Hòa", converted: true }
  );
  assert.throws(
    () =>
      convertLegacyAddress({
        province: "Hậu Giang",
        district: "Huyện Châu Thành",
        ward: "Xã Long Thạnh",
      }),
    AmbiguousLegacyAddressError
  );
  assert.equal(sameAddressUnitName("Xã An", "Phường An"), false);
  assert.equal(tokenContainsAddressPhrase("Số 10 đường A", "Số 1"), false);
});

test("split ward candidates only accept same old district evidence", () => {
  const p4 = splitLegacyAddressCandidates({
    province: "TP. Hồ Chí Minh",
    district: "Quận 4",
    ward: "Phường 4",
  });
  assert.ok(p4?.some((c) => /Khánh Hội/.test(c.ward)));
  assert.ok(
    matchSplitLegacyAddressCandidate(
      p4,
      {
        province: "Thành phố Hồ Chí Minh",
        ward: "Phường Khánh Hội",
        detailedAddress: "Số 1, Phường 4, Quận 4, TP. Hồ Chí Minh",
      },
      "Phường 4"
    )
  );
  assert.equal(
    matchSplitLegacyAddressCandidate(
      p4,
      {
        province: "Thành phố Hồ Chí Minh",
        ward: "Phường Khánh Hội",
        detailedAddress: "Số 1, Phường 14, Quận 4, TP. Hồ Chí Minh",
      },
      "Phường 4"
    ),
    null
  );

  const quangTrung = splitLegacyAddressCandidates({
    province: "TP. Hà Nội",
    district: "Quận Đống Đa",
    ward: "Phường Quang Trung",
  });
  assert.ok(quangTrung?.some((c) => /Đống Đa/.test(c.ward)));

  // Order 0159: Dai Ang split into Ngoc Hoi + Thuong Tin, but SPX fuzzy
  // maps old Huyen Thanh Tri to new Xa Thanh Tri. Candidates must be the
  // proven split targets (not district-derived Nam Phu), and Doi 9 /
  // Thon Dai Ang detail proves the Ngoc Hoi route without guessing.
  const daiAng = splitLegacyAddressCandidates({
    province: "TP. Hà Nội",
    district: "Huyện Thanh Trì",
    ward: "Xã Đại áng",
  });
  assert.deepEqual(
    daiAng.map((c) => c.ward).sort(),
    ["Xã Ngọc Hồi", "Xã Thường Tín"]
  );
  assert.deepEqual(
    splitLegacyAddressDetailRoute({
      province: "TP. Hà Nội",
      district: "Huyện Thanh Trì",
      ward: "Xã Đại áng",
      detail: "Đội 9",
      originalAddress: "Đội 9, Xã Đại áng, Huyện Thanh Trì, TP. Hà Nội",
    }),
    { province: "Thành phố Hà Nội", ward: "Xã Ngọc Hồi", converted: true }
  );
  assert.equal(
    splitLegacyAddressDetailRoute({
      province: "TP. Hà Nội",
      district: "Huyện Thanh Trì",
      ward: "Xã Đại áng",
      detail: "",
      originalAddress: "Xã Đại áng, Huyện Thanh Trì, TP. Hà Nội",
    }),
    null
  );

  // Order 0169: Phuong Cong Hoa (Thanh pho Chi Linh, Hai Duong) split
  // into Chu Van An + Tran Hung Dao (Resolution 1669 clauses 34/36).
  // Candidates must be exactly those proven targets -- not all six new
  // Chi Linh wards, and never the fuzzy traps Phuong Hai Duong (old
  // province name) or Phuong Chi Linh (old district name). Ngo 48
  // Duong Con Son detail proves the Tran Hung Dao route.
  const congHoa = splitLegacyAddressCandidates({
    province: "Hải Dương",
    district: "Thành phố Chí Linh",
    ward: "Phường Cộng Hoà",
  });
  assert.deepEqual(
    congHoa.map((c) => c.ward).sort(),
    ["Phường Chu Văn An", "Phường Trần Hưng Đạo"]
  );
  assert.ok(congHoa.every((c) => c.province === "Thành phố Hải Phòng"));
  assert.deepEqual(
    splitLegacyAddressDetailRoute({
      province: "Hải Dương",
      district: "Thành phố Chí Linh",
      ward: "Phường Cộng Hoà",
      detail: "Nhà số 8 ngõ 48 đường Côn Sơn",
      originalAddress:
        "Nhà số 8 ngõ 48 đường Côn Sơn, Phường Cộng Hoà, Thành phố Chí Linh, Hải Dương",
    }),
    {
      province: "Thành phố Hải Phòng",
      ward: "Phường Trần Hưng Đạo",
      converted: true,
    }
  );
  assert.equal(
    splitLegacyAddressDetailRoute({
      province: "Hải Dương",
      district: "Thành phố Chí Linh",
      ward: "Phường Cộng Hoà",
      detail: "",
      originalAddress: "Phường Cộng Hoà, Thành phố Chí Linh, Hải Dương",
    }),
    null
  );


  // Order 0177: Phuong Phu My (Quan 7) split into Phu Thuan + Tan My
  // (Resolution 1685 clauses 19/20). Candidates must be exactly those
  // proven targets -- never the same-named new Phuong Phu My elsewhere
  // in merged Ho Chi Minh City that SPX fuzzy search returns. Chung cu
  // Duc Khai / 15B Nguyen Luong Bang detail proves the Tan My route;
  // a bare split-ward address still blocks.
  const phuMy = splitLegacyAddressCandidates({
    province: "TP. Hồ Chí Minh",
    district: "Quận 7",
    ward: "Phường Phú Mỹ",
  });
  assert.deepEqual(
    phuMy.map((c) => c.ward).sort(),
    ["Phường Phú Thuận", "Phường Tân Mỹ"]
  );
  assert.deepEqual(
    splitLegacyAddressDetailRoute({
      province: "TP. Hồ Chí Minh",
      district: "Quận 7",
      ward: "Phường Phú Mỹ",
      detail: "Lốc A1 Chung cư Đức Khải 15B đường Nguyễn Lương Bằng",
      originalAddress:
        "Lốc A1 Chung cư Đức Khải 15B đường Nguyễn Lương Bằng, TP. Hồ Chí Minh, Quận 7, Phường Phú Mỹ",
    }),
    {
      province: "Thành phố Hồ Chí Minh",
      ward: "Phường Tân Mỹ",
      converted: true,
    }
  );
  assert.equal(
    splitLegacyAddressDetailRoute({
      province: "TP. Hồ Chí Minh",
      district: "Quận 7",
      ward: "Phường Phú Mỹ",
      detail: "",
      originalAddress: "Phường Phú Mỹ, Quận 7, TP. Hồ Chí Minh",
    }),
    null
  );
  // Province written with its new name still finds the proven override.
  assert.deepEqual(
    splitLegacyAddressCandidates({
      province: "Thành phố Hải Phòng",
      district: "Thành phố Chí Linh",
      ward: "Phường Cộng Hoà",
    }).map((c) => c.ward).sort(),
    ["Phường Chu Văn An", "Phường Trần Hưng Đạo"]
  );

  const tanPhong = legacyDistrictRouteCandidates({
    province: "Tỉnh Tây Ninh",
    district: "Huyện Tân Biên",
    ward: "Xã Tân Phong",
  });
  assert.ok(tanPhong?.some((c) => /Tân Biên/.test(c.ward) && /Tây Ninh/.test(c.province)));
  assert.equal(
    matchSplitLegacyAddressCandidate(
      tanPhong,
      {
        province: "Tỉnh Sơn La",
        ward: "Xã Tân Phong",
        detailedAddress: "Xã Tân Phong, Huyện Tân Biên, Tỉnh Tây Ninh",
      },
      "Xã Tân Phong"
    ),
    null
  );
});

test("address book search uses contact_phone and 100-row pages", () => {
  const bodies = buildSpxAddressSearchBodies(2, "0900000001", 3);
  assert.equal(bodies[0].contact_phone, "900000001");
  assert.equal(bodies[0].count, 100);
  assert.deepEqual(
    bodies.slice(1).map((b) => b.pageno),
    [1, 2, 3]
  );
  const expected = {
    phone: "0900000001",
    detailAddress: "Số 1, Đường A, Phường Bình Cơ, Thành phố Hồ Chí Minh",
    state: "Thành phố Hồ Chí Minh",
    city: "Phường Bình Cơ",
    type: 2,
  };
  const row = {
    address_id: "a1",
    type: 2,
    contact_phone: "84900000001",
    province: "Thành phố Hồ Chí Minh",
    district: "Phường Bình Cơ",
    detail: expected.detailAddress,
  };
  assert.equal(findExactSpxAddressId([row], expected)?.addressId, "a1");
  assert.equal(
    findExactSpxAddressId([{ ...row, detail: expected.detailAddress.replace("Số 1", "Số 10") }], expected),
    null
  );
  assert.equal(
    findContainedSpxAddressId(
      [{ ...row, detail: "Số 1, Đường A" }],
      expected
    )?.addressId,
    "a1"
  );
});

test("cookie payload keeps original detail, partial COD, quantity and mutual check", () => {
  const original =
    "Số 66 đường 1/4, Thị trấn Cát Bà, Huyện Cát Hải, TP. Hải Phòng";
  const payload = buildWebCreatePayload(
    {
      orderCode: "0127",
      customerName: "Phạm Thảo",
      customerPhone: "0900000001",
      deliverState: "TP. Hải Phòng",
      deliverCity: "Huyện Cát Hải",
      deliverDistrict: "Thị trấn Cát Bà",
      deliverDetail: "Số 66 đường 1/4",
      deliverOriginalAddress: original,
      items: [
        { name: "HANH 100g", sku: "HANH-100", weightGrams: 100, price: 50000, quantity: 2 },
        { name: "HANH 200g", sku: "HANH-200", weightGrams: 200, price: 90000, quantity: 1 },
      ],
      totalWeightGrams: 400,
      codAmount: 40000,
      isCod: false,
    },
    sender
  );
  assert.equal(payload.deliver_info.deliver_detail_address, original);
  assert.equal(payload.parcel_info.customer_tracking_no, "");
  assert.equal(payload.parcel_info.parcel_item_quantity, 3);
  assert.equal(payload.fulfillment_info.cod_collection, 1);
  assert.equal(payload.fulfillment_info.cod_amount, 40000);
  assert.equal(payload.fulfillment_info.allow_mutual_check, 1);
  assert.equal(payload.fulfillment_info.allow_try_on, 0);
});

test("official payload validates route/items and always sends COD/item_list", () => {
  const config = { sender, payer: "SHOP" };
  const input = {
    orderCode: "0127",
    customerName: "Phạm Thảo",
    customerPhone: "0900000001",
    deliverState: "TP. Hải Phòng",
    deliverCity: "Huyện Cát Hải",
    deliverDistrict: "Thị trấn Cát Bà",
    deliverDetail: "Số 66 đường 1/4",
    deliverOriginalAddress:
      "Số 66 đường 1/4, Thị trấn Cát Bà, Huyện Cát Hải, TP. Hải Phòng",
    items: [
      { name: "HANH 100g", sku: "HANH-100", weightGrams: 100, price: 50000, quantity: 1 },
      { name: "HANH 200g", sku: "HANH-200", weightGrams: 200, price: 90000, quantity: 1 },
    ],
    totalWeightGrams: 300,
    codAmount: 0,
    isCod: true,
  };
  const payload = buildSpxOrderPayload(input, config);
  assert.match(payload.order_id, /^0127-/);
  assert.notEqual(payload.order_id, buildSpxOrderPayload(input, config).order_id);
  assert.equal(payload.fulfillment_info.cod_collection, 0);
  assert.equal(payload.fulfillment_info.cod_amount, 0);
  assert.equal(payload.parcel_info.item_list.length, 2);
  assert.equal(payload.return_info.return_phone, "900000009");
  assert.match(payload.deliver_info.deliver_detail_address, /Cát Bà/);

  assert.throws(
    () =>
      buildSpxOrderPayload(
        { ...input, items: [{ ...input.items[0], quantity: 0 }] },
        config
      ),
    /số lượng/
  );
  assert.throws(
    () =>
      buildSpxOrderPayload(
        { ...input, items: [{ ...input.items[0], weightGrams: 0 }] },
        config
      ),
    /cân nặng/
  );
  assert.throws(
    () =>
      validateSpxOfficialRouteAddress(
        { state: "TP. Hồ Chí Minh", city: "Quận 4", district: "Phường 4" },
        "nhận hàng"
      ),
    /bị chia|địa chỉ mới 2 cấp/
  );

  const update = buildSpxUpdateV2Payload({
    trackingNo: "SPXVN00000000000C",
    orderId: "0127",
    sender,
    deliver: {
      name: "Phạm Thảo",
      phone: "0900000001",
      state: "TP. Hải Phòng",
      city: "Huyện Cát Hải",
      district: "Thị trấn Cát Bà",
      detailAddress: input.deliverOriginalAddress,
    },
    parcelWeightKg: 0.3,
    parcelItemName: "HANH",
    parcelItemQuantity: 2,
    itemList: input.items,
    paymentRole: 1,
    codCollection: 0,
    codAmount: 40000,
    pickupTime: 1,
    allowMutualCheck: true,
  });
  assert.equal(update.cod_collection, 1);
  assert.equal(update.cod_amount, 40000);
  assert.equal(update.item_list.length, 2);
});

test("voucher and legacy fallback require definite retcodes", () => {
  assert.equal(isVoucherError({ retcode: 20402, message: "voucher" }), true);
  assert.equal(isVoucherError({ message: "voucher info invalid" }), false);
  assert.equal(isSpxLegacyAddressFallbackError({ retcode: 120023 }), true);
  assert.equal(isSpxLegacyAddressFallbackError({ retcode: 2501 }), true);
  assert.equal(isSpxLegacyAddressFallbackError({ message: "120023" }), false);
  assert.equal(
    isSpxLegacyAddressFallbackError({ retcode: 120023, uncertain: true }),
    false
  );
});

test("error classifier separates data/config/SPX/app/uncertain and scrubs phone", () => {
  assert.equal(
    classifySpxPushError(new Error("Địa chỉ nhận hàng chưa đủ tỉnh và xã/phường")).category,
    "DATA"
  );
  assert.equal(
    classifySpxPushError(Object.assign(new Error("expired"), { code: "SPX_COOKIE_EXPIRED" })).category,
    "CONFIG"
  );
  assert.equal(
    classifySpxPushError(Object.assign(new Error("bank not verified"), { retcode: 123 })).category,
    "CONFIG"
  );
  assert.equal(
    classifySpxPushError(Object.assign(new Error("Duplicated item name"), { retcode: 20712 })).category,
    "APP"
  );
  assert.equal(
    classifySpxPushError(Object.assign(new Error("location not found"), { retcode: 2501 })).category,
    "SPX"
  );
  const uncertain = classifySpxPushError(
    Object.assign(new Error("timeout"), { uncertain: true, code: "SPX_OUTCOME_UNKNOWN" })
  );
  assert.equal(uncertain.category, "UNCERTAIN");
  assert.equal(uncertain.retryable, false);
  assert.doesNotMatch(scrubSpxPushMessage("gọi 0900 000 001"), /0900/);
  const dupRef = classifySpxPushError(
    Object.assign(
      new Error("The customer reference no. has been used already, please input the new one and submit the order again"),
      { retcode: 2635 }
    )
  );
  assert.equal(dupRef.category, "SPX");
  assert.match(dupRef.message, /2635/);
  assert.match(validateSpxCodAmount(200000, 100000), /lớn hơn tổng đơn/);
  assert.match(validateSpxCodAmount(20000001, 30000000), /vượt giới hạn/);
});

test("reconcile distinguishes none, match and ambiguous", () => {
  const target = {
    orderCode: "0127",
    phone: "0900000001",
    codAmount: 100000,
    claimAt: 1700000000000,
  };
  const row = (tn) => ({
    order_info: { spx_tn: tn, ctime: 1700000000 },
    deliver_info: { deliver_phone: "84900000001" },
    fulfillment_info: { cod_amount: 100000 },
  });
  const refA = uniqueSpxCustomerReference("0132");
  const refB = uniqueSpxCustomerReference("0132");
  assert.match(refA, /^0132-/);
  assert.notEqual(refA, refB);
  const byRef = row("SPXREF");
  byRef.parcel_info = { customer_tracking_no: refA };
  assert.equal(
    findSpxListMatchResult([byRef], { ...target, orderCode: "0132" }).status,
    "match"
  );
  assert.equal(findSpxListMatchResult([], target).status, "none");
  assert.equal(findSpxListMatchResult([row("SPX1")], target).status, "match");
  assert.equal(
    findSpxListMatchResult([row("SPX1"), row("SPX2")], target).status,
    "ambiguous"
  );
});

test("address patch and picker preserve entered original over stale split fields", () => {
  const entered =
    "Số 66 đường 1/4, Thị trấn Cát Bà, Huyện Cát Hải, TP. Hải Phòng";
  const normalized = normalizeAddressPatch(
    {
      province: "Tỉnh Long An",
      district: "Huyện Thủ Thừa",
      ward: "Xã Long Thạnh",
      detailAddress: "Ấp cũ",
      fullAddress: "Ấp cũ, Xã Long Thạnh, Huyện Thủ Thừa, Tỉnh Long An",
      customerAddress: "Ấp cũ, Xã Long Thạnh, Huyện Thủ Thừa, Tỉnh Long An",
    },
    {
      fullAddress: entered,
      province: "Tỉnh Long An",
      district: "Huyện Thủ Thừa",
      ward: "Xã Long Thạnh",
      detailAddress: "Ấp cũ",
    },
    parseVietnameseAddress
  );
  assert.equal(normalized.fullAddress, entered);
  assert.match(normalized.shippingWard, /Cát Bà/);

  assert.equal(
    buildFullAddress({
      era: "old",
      province: "TP. Hải Phòng",
      district: "Huyện Cát Hải",
      ward: "Thị trấn Cát Bà",
      detail: "Số 66 đường 1/4",
      originalAddress: entered,
    }),
    entered
  );
  assert.match(read("src/components/orders/AddressPicker.tsx"), /originalAddress/);
});

test("carrier gate reports concrete missing data", () => {
  const check = validateOrderForCarrier(
    {
      customerPhone: "",
      address: "",
      ward: "",
      district: "",
      province: "",
      fullAddress: "",
      items: [],
    },
    { strictAddress: true }
  );
  assert.equal(check.ok, false);
  assert.ok(check.missing.includes("phone"));
  assert.ok(check.missing.includes("address"));
  assert.ok(check.missing.includes("products"));
});

test("source contracts: fuzzy full address, find-before-save, classified UI errors", () => {
  const cookie = read("src/lib/spxCookieClient.ts");
  assert.match(cookie, /legacyDistrictRouteCandidates/);
  assert.match(cookie, /spxWebFuzzyAddress\(cookie, withContact\)/);
  assert.match(cookie, /spxWebFuzzyAddress\(cookie, addressOnly\)/);
  // Disambiguating fallback when fuzzy traps on old province/district
  // names that are now new ward names (0169: Hai Duong / Chi Linh).
  assert.match(cookie, /candidateProvinces\.length === 1/);
  assert.match(cookie, /\$\{input\.detail\}, \$\{candidateProvinces\[0\]\}/);
  assert.match(cookie, /\$\{input\.detail\}, \$\{input\.ward\}, \$\{bareDistrict\}/);
  assert.match(cookie, /Find-before-save/);
  assert.match(cookie, /verifyMismatch/);
  const route = read("src/app/api/spx/route.ts");
  assert.match(route, /codForOrder/);
  assert.match(route, /findSpxListMatchResult/);
  assert.match(route, /fetchSpxOrdersForReconcile/);
  const store = read("src/stores/useCrmStore.ts");
  assert.match(store, /userAction/);
  assert.match(store, /uncertain/);
});

test("uncertain SPX create reconciles immediately and on manual sync (case 0129)", () => {
  const route = read("src/app/api/spx/route.ts");
  // Uncertain outcome: reconcile against the SPX list in the same
  // request instead of leaving the order stuck in NEW.
  assert.match(route, /doi chieu sau ket qua chua ro/);
  assert.match(route, /reconcileSpxCreate\(\s*order,\s*await fetchSpxOrdersForReconcile\(parsed\?\.at/);
  // Uncertain claim keeps the original claim timestamp so the
  // phone + COD match window stays anchored to the create attempt.
  assert.match(route, /formatSpxCreateClaim\("uncertain", token, parsed\?\.at \|\| Date\.now\(\)\)/);
  // Adopted waybill moves the order to waiting-for-pickup.
  assert.match(route, /status: "WAITING_SHIPPER",\s*carrierProvider: "SPX",\s*carrierTrackingCode: match\.trackingNo/);

  const refresh = read("src/lib/spxTrackingRefresh.ts");
  assert.match(refresh, /reconcileUncertainSpxCreates/);
  assert.match(refresh, /carrierStatus: \{ startsWith: "SPX_CREATE_" \}/);
  assert.match(refresh, /findSpxListMatchResult\(list/);
  assert.match(refresh, /adoptedUncertainCount/);
});

test("push failures keep exact step and a durable attempt log (case 0129 root cause)", async () => {
  const { classifySpxPushError, spxPushErrorBody } = await import(
    "../src/lib/spxPushErrors.ts"
  );
  const err = Object.assign(new Error("hết thời gian chờ sau khi đã gửi"), {
    uncertain: true,
    code: "SPX_OUTCOME_UNKNOWN",
    spxStep: "create",
  });
  const c = classifySpxPushError(err);
  assert.equal(c.step, "create");
  assert.match(c.message, /bước gửi yêu cầu tạo vận đơn/);
  assert.equal(spxPushErrorBody(err).step, "create");

  const {
    appendSpxPushAttempt,
    buildSpxPushAttempt,
    parseSpxPushAttempts,
    spxPushAttemptKey,
  } = await import("../src/lib/spxPushAttemptLog.ts");
  const attempt = buildSpxPushAttempt({
    startedAt: Date.now() - 5000,
    steps: { "resolve-address": 1200, "check-fee": 900, create: 2900 },
    error: err,
  });
  assert.equal(attempt.result, "uncertain");
  assert.equal(attempt.step, "create");
  assert.equal(attempt.steps.create, 2900);
  let log = [];
  for (let i = 0; i < 12; i++) log = appendSpxPushAttempt(log, attempt);
  assert.equal(log.length, 10);
  assert.equal(parseSpxPushAttempts(JSON.stringify(log)).length, 10);
  assert.equal(parseSpxPushAttempts("not json").length, 0);
  assert.match(spxPushAttemptKey("order-1"), /^spx_push_attempts:/);

  const cookie = read("src/lib/spxCookieClient.ts");
  // Idempotent reads retry once; mutating calls never auto-retry.
  assert.match(cookie, /spxWebFetchOnce/);
  assert.match(cookie, /!opts\.mutating/);
  // Complete phone search skips full address-book pagination.
  assert.match(cookie, /phoneTotal <= 100 && phoneRows >= phoneTotal/);
  // Step timings are reported out of the create flow.
  assert.match(cookie, /onStep\?\.\(name, Date\.now\(\) - t0\)/);
  assert.match(cookie, /e\.spxStep = name/);

  const route = read("src/app/api/spx/route.ts");
  assert.match(route, /export const maxDuration = 300/);
  assert.match(route, /recordSpxPushAttempt/);
  assert.match(route, /buildSpxPushAttempt\(\{\s*startedAt: pushStartedAt,\s*steps: pushSteps,\s*error: e,/);
});

test("create response fail_list is a definite rejection, not uncertain (0132)", () => {
  // Envelope retcode 0 + empty list + fail_list: SPX rejected the single
  // order and created nothing. The retcode/message must survive so the
  // voucher and legacy-address fallbacks can run and the journal shows
  // the real reason instead of SPX_OUTCOME_UNKNOWN.
  const rejected = parseSpxCreateResponse({
    list: [],
    fail_list: [{ retcode: 120023, message: "NotSupportCodDeliverAddress" }],
  });
  assert.equal(rejected.created, null);
  assert.equal(rejected.failure.retcode, 120023);
  assert.match(rejected.failure.message, /NotSupportCod/);
  assert.ok(isSpxLegacyAddressFallbackError({ retcode: rejected.failure.retcode }));

  const voucherRejected = parseSpxCreateResponse({
    fail_list: [{ retcode: 20402, message: "voucher info invalid" }],
  });
  assert.equal(voucherRejected.failure.retcode, 20402);

  const ok = parseSpxCreateResponse({
    list: [{ order_sn: "VN1", spx_tn: "SPXVN1C", retcode: 0 }],
    fail_list: [],
  });
  assert.equal(ok.created.spx_tn, "SPXVN1C");
  assert.equal(ok.failure, null);

  const okSuccessList = parseSpxCreateResponse({
    success_list: [{ order_sn: "VN2", spx_tn: "SPXVN2C" }],
  });
  assert.equal(okSuccessList.created.spx_tn, "SPXVN2C");

  // Truly empty/unknown shape stays uncertain, with keys for diagnosis.
  const unknown = parseSpxCreateResponse({ list: [] });
  assert.equal(unknown.created, null);
  assert.equal(unknown.failure, null);
  assert.deepEqual(unknown.responseKeys, ["list"]);

  const cookie = read("src/lib/spxCookieClient.ts");
  assert.match(cookie, /parseSpxCreateResponse\(data\)/);
  assert.match(cookie, /data\.fail_list\[0\]/);
});

test("create response abnormal_list is a definite rejection with SPX reason (0132 partial retry)", () => {
  // 17/12/2026 retry with partial delivery ticked: envelope retcode 0,
  // data = {abnormal_list, ctime, merchant_type_name, account_id}, no
  // tracking number, SPX list held no waybill for the customer. This
  // must not be "uncertain": SPX created nothing, claim is released,
  // and the journal keeps SPX's exact abnormal reason.
  const abnormal = parseSpxCreateResponse({
    abnormal_list: [{ retcode: 12345, abnormal_reason: "partial delivery not supported" }],
    ctime: 1797471982,
    merchant_type_name: "merchant",
    account_id: 1,
  });
  assert.equal(abnormal.created, null);
  assert.equal(abnormal.failure.retcode, 12345);
  assert.equal(abnormal.failure.source, "abnormal_list");
  assert.match(abnormal.failure.message, /partial delivery not supported/);

  // Entry without message/retcode still surfaces a classified reason
  // with sanitized diagnostic fields, never phone/address.
  const bare = parseSpxCreateResponse({
    abnormal_list: [{ abnormal_type: 7, deliver_phone: "84900000009" }],
    ctime: 1797471982,
    merchant_type_name: "merchant",
    account_id: 1,
  });
  assert.equal(bare.created, null);
  assert.match(bare.failure.message, /abnormal_list/);
  assert.match(bare.failure.message, /abnormal_type=7/);
  assert.doesNotMatch(bare.failure.message, /84900000009/);
});

test("push journal records partial/mutual choices; VC label needs a real waybill", async () => {
  const { buildSpxPushAttempt } = await import("../src/lib/spxPushAttemptLog.ts");
  const attempt = buildSpxPushAttempt({
    startedAt: Date.now(),
    steps: { create: 10 },
    error: new Error("SPX rejected"),
    allowPartialDelivery: true,
    allowMutualCheck: true,
  });
  assert.equal(attempt.allowPartialDelivery, true);
  assert.equal(attempt.allowMutualCheck, true);

  const route = read("src/app/api/spx/route.ts");
  assert.match(route, /allowPartialDelivery: partialDelivery\.value/);
  assert.match(route, /allowMutualCheck: mutualCheck\.value/);

  // Desktop VC cell, mobile carrier label, journey column, invoice and
  // export must not show SPX for a failed/uncertain push that only has
  // carrierProvider recorded and no tracking code (order 0132).
  const page = read("src/app/orders/page.tsx");
  assert.match(page, /const hasCarrierWaybill =/);
  assert.match(page, /\{hasCarrierWaybill\(o\) \? \(/);
  assert.match(page, /hasCarrierWaybill\(o\) \? o\.carrierProvider/);
  assert.match(page, /const journeyLine1 = journeyTracking \|\| "";/);
  assert.doesNotMatch(page, /journeyTracking \|\| o\.carrierProvider/);
});

test("SPX create finalize moves order to WAITING_SHIPPER server-side (0159)", () => {
  const route = read("src/app/api/spx/route.ts");
  const finalize = route.slice(
    route.indexOf("async function finalizeSpxCreate"),
    route.indexOf("async function failSpxCreate")
  );
  assert.match(finalize, /status: \(data as any\)\.status \|\| "WAITING_SHIPPER"/);
});
