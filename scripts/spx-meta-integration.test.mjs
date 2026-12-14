// SPX/Meta integration fixes. Run: node --test scripts/spx-meta-integration.test.mjs
// Pure logic + source-contract checks; no DB/network/real shipments.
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
  findExactSpxAddressId,
  assertSpxCancelConfirmed,
  isUnsupportedCodDeliverAddressError,
  SpxUncertainOutcomeError,
} = await import("../src/lib/spxCookieClient.ts");
const { assertSpxShipmentConfirmed } = await import("../src/lib/spxClient.ts");
const {
  convertLegacyAddress,
  AmbiguousLegacyAddressError,
  splitLegacyAddressCandidates,
  matchSplitLegacyAddressCandidate,
} = await import(
  "../src/lib/vietnamAddressConversion.ts"
);
const { sanitizeLabelHtml } = await import("../src/lib/labelSanitize.ts");
const { collectAccountsPages } = await import("../src/lib/exchangeTokenPages.ts");
const { sanitizeMetaError } = await import("../src/lib/facebookAdsLogic.js");
const { spxLabelBlockReason } = await import("../src/lib/spxLabelQueries.ts");

test("address_id reuse requires exact detail/province/ward/phone", () => {
  const expected = {
    phone: "0900000001",
    detailAddress: "Số 1, Đường A, Xã Yên Mỹ, Tỉnh Hưng Yên",
    state: "Tỉnh Hưng Yên",
    city: "Xã Yên Mỹ",
    type: 2,
  };
  const row = {
    address_id: "addr-1",
    id: 7,
    type: 2,
    contact_phone: "84900000001",
    province: "Tỉnh Hưng Yên",
    district: "Xã Yên Mỹ",
    detail: "Số 1, Đường A, Xã Yên Mỹ, Tỉnh Hưng Yên",
  };
  assert.deepEqual(findExactSpxAddressId([row], expected), {
    addressId: "addr-1",
    addressPkId: 7,
  });
  // "Số 10" must never match "Số 1" (old substring matching did).
  assert.equal(
    findExactSpxAddressId(
      [{ ...row, detail: "Số 10, Đường A, Xã Yên Mỹ, Tỉnh Hưng Yên" }],
      expected
    ),
    null
  );
  assert.equal(
    findExactSpxAddressId([{ ...row, contact_phone: "0900000002" }], expected),
    null
  );
  assert.equal(findExactSpxAddressId([{ ...row, contact_phone: "" }], expected), null);
  assert.equal(
    findExactSpxAddressId([{ ...row, province: "Thành phố Cần Thơ" }], expected),
    null
  );
  assert.equal(
    findExactSpxAddressId([{ ...row, district: "Xã Trung Hưng" }], expected),
    null
  );
  assert.equal(findExactSpxAddressId([{ ...row, province: "" }], expected), null);
  assert.equal(findExactSpxAddressId([{ ...row, type: 1 }], expected), null);
});

test("legacy conversion blocks contradictory district and split ward", () => {
  // Ward exists in the old province but under a different district:
  // the district must not be silently ignored.
  assert.throws(
    () =>
      convertLegacyAddress({
        province: "Hậu Giang",
        district: "Huyện Châu Thành",
        ward: "Xã Long Thạnh",
      }),
    AmbiguousLegacyAddressError
  );
  // Split ward under the wrong district must not route via another ward.
  assert.throws(
    () =>
      convertLegacyAddress({
        province: "An Giang",
        district: "Huyện Châu Phú",
        ward: "Xã Phú Hội",
      }),
    AmbiguousLegacyAddressError
  );
  // Split ward under its real district stays blocked.
  assert.throws(
    () =>
      convertLegacyAddress({
        province: "An Giang",
        district: "Huyện An Phú",
        ward: "Xã Phú Hội",
      }),
    AmbiguousLegacyAddressError
  );
  // Proven predecessor district of a new ward is still accepted.
  assert.deepEqual(
    convertLegacyAddress({
      province: "Thành phố Hồ Chí Minh",
      district: "Thành phố Tân Uyên",
      ward: "Phường Bình Cơ",
    }),
    { province: "Thành phố Hồ Chí Minh", ward: "Phường Bình Cơ", converted: false }
  );
  assert.deepEqual(
    convertLegacyAddress({
      province: "Thành phố Hải Phòng",
      district: "Huyện Nam Sách",
      ward: "Xã Nam Chính",
    }),
    { province: "Thành phố Hải Phòng", ward: "Xã Trần Phú", converted: true }
  );
  assert.deepEqual(
    convertLegacyAddress({
      province: "Bình Dương",
      district: "Thành phố Tân Uyên",
      ward: "Phường Bình Cơ",
    }),
    { province: "Thành phố Hồ Chí Minh", ward: "Phường Bình Cơ", converted: true }
  );
});

test("split legacy ward resolves only to proven same-district SPX candidate", () => {
  const q4 = splitLegacyAddressCandidates({
    province: "TP. Hồ Chí Minh",
    district: "Quận 4",
    ward: "Phường 4",
  });
  assert.ok(q4.some((c) => c.ward === "Phường Khánh Hội"));
  assert.deepEqual(
    matchSplitLegacyAddressCandidate(
      q4,
      {
        province: "Thành phố Hồ Chí Minh",
        ward: "Phường Khánh Hội",
        detailedAddress: "Số 106/2 Đường Số 6, Phường 4, Quận 4",
      },
      "Phường 4"
    ),
    { province: "Thành phố Hồ Chí Minh", ward: "Phường Khánh Hội", converted: true }
  );
  // Same-named/other-district ward is not in the candidate allow-list.
  assert.equal(
    matchSplitLegacyAddressCandidate(
      q4,
      {
        province: "Thành phố Hồ Chí Minh",
        ward: "Phường Bến Thành",
        detailedAddress: "Số 106/2 Đường Số 6, Phường 4, Quận 4",
      },
      "Phường 4"
    ),
    null
  );
  const dongDa = splitLegacyAddressCandidates({
    province: "TP. Hà Nội",
    district: "Quận Đống Đa",
    ward: "Phường Quang Trung",
  });
  assert.deepEqual(
    matchSplitLegacyAddressCandidate(
      dongDa,
      {
        province: "Thành phố Hà Nội",
        ward: "Phường Đống Đa",
        detailedAddress: "Số 30, Ngõ 100 Phố Tây Sơn, Phường Quang Trung, Quận",
      },
      "Phường Quang Trung"
    ),
    { province: "Thành phố Hà Nội", ward: "Phường Đống Đa", converted: true }
  );
  // Fuzzy detail that lost the legacy ward is not enough evidence.
  assert.equal(
    matchSplitLegacyAddressCandidate(
      dongDa,
      {
        province: "Thành phố Hà Nội",
        ward: "Phường Đống Đa",
        detailedAddress: "Số 30, Ngõ 100 Phố Tây Sơn",
      },
      "Phường Quang Trung"
    ),
    null
  );
  const client = read("src/lib/spxCookieClient.ts");
  assert.match(client, /convertAddressForSpx/);
  assert.match(client, /address_uncertain_tag/);
});

test("120023 fallback only on definite retcode 120023", () => {
  assert.equal(isUnsupportedCodDeliverAddressError({ retcode: 120023 }), true);
  assert.equal(
    isUnsupportedCodDeliverAddressError({
      message: "NotSupportCodDeliverAddressErrorCode",
    }),
    false
  );
  assert.equal(
    isUnsupportedCodDeliverAddressError({ retcode: 120023, uncertain: true }),
    false
  );
  assert.equal(isUnsupportedCodDeliverAddressError(new Error("120023")), false);
});

test("SPX cancel/update success requires a matching confirmation record", () => {
  assert.equal(
    assertSpxCancelConfirmed({ list: [{ order_sn: "VN1" }], fail_list: [] }, "VN1")
      .length,
    1
  );
  assert.throws(
    () => assertSpxCancelConfirmed({ list: [], fail_list: [] }, "VN1"),
    SpxUncertainOutcomeError
  );
  assert.throws(
    () =>
      assertSpxCancelConfirmed(
        { list: [{ order_sn: "VN-OTHER" }], fail_list: [] },
        "VN1"
      ),
    SpxUncertainOutcomeError
  );
  assert.throws(
    () =>
      assertSpxCancelConfirmed(
        { list: [], fail_list: [{ order_sn: "VN1", message: "no" }] },
        "VN1"
      ),
    /hủy vận đơn thất bại|no/
  );

  assert.equal(
    assertSpxShipmentConfirmed(
      { orders: [{ tracking_no: "SPX1" }] },
      "SPX1",
      "hủy đơn"
    ).tracking_no,
    "SPX1"
  );
  assert.throws(
    () => assertSpxShipmentConfirmed({ orders: [] }, "SPX1", "sửa đơn"),
    (e) => e.uncertain === true && e.code === "SPX_OUTCOME_UNKNOWN"
  );
  assert.throws(
    () =>
      assertSpxShipmentConfirmed(
        { update_order_result_list: [{ result_code: 0 }] },
        "SPX1",
        "sửa đơn"
      ),
    (e) => e.uncertain === true
  );
  assert.throws(
    () =>
      assertSpxShipmentConfirmed(
        { fail_list: [{ tracking_no: "SPX1", message: "rejected" }] },
        "SPX1",
        "sửa đơn"
      ),
    /rejected/
  );
});

test("label sanitizer blocks SVG handler/entity/srcset/animation", () => {
  const dirty =
    '<svg onload="alert(1)"><animate attributeName="href" values="javascript:alert(1)"/>' +
    '<set attributeName="href" to="javascript:alert(1)"/>' +
    '<handler>alert(1)</handler><foreignObject><div onclick="x()">y</div></foreignObject>' +
    '<a href="&#106;avascript:alert(1)">x</a>' +
    '<a href="java&#9;script:alert(1)">y</a>' +
    '<image href="https://evil.example/x.svg"/>' +
    '<rect width="10" height="10"/></svg>' +
    '<img src="ok.png" srcset="https://evil.example/x.png 1x, data:image/svg+xml;base64,AAAA 2x">' +
    '<div style="animation: spin 1s; width:75mm">z</div>' +
    "<style>@keyframes spin{from{opacity:0}to{opacity:1}} .a{color:red}</style>" +
    '<svg/onload=alert(1)></svg>';
  const clean = sanitizeLabelHtml(dirty);
  assert.doesNotMatch(clean, /animate|handler|foreignObject|onload|onclick/i);
  assert.doesNotMatch(clean, /javascript:|srcset|evil\.example|@keyframes|animation/i);
  assert.match(clean, /<rect/);
  assert.match(clean, /width:75mm/);
  assert.match(clean, /ok\.png/);
});

test("label print blocked for cancelled/returned orders", () => {
  assert.match(spxLabelBlockReason({ status: "CANCELLED" }), /đã hủy/);
  assert.match(spxLabelBlockReason({ status: "WAITING_SHIPPER", spxStatus: 8 }), /đã hủy/);
  assert.match(spxLabelBlockReason({ status: "RETURNED" }), /hoàn/);
  assert.match(spxLabelBlockReason({ status: "SHIPPED", spxStatus: 10 }), /hoàn/);
  assert.equal(spxLabelBlockReason({ status: "WAITING_SHIPPER", spxStatus: 3 }), null);
  const service = read("src/lib/spxLabelService.ts");
  assert.match(service, /spxLabelBlockReason\(order\)/);
  assert.match(service, /SPX-MAU-KHONG-PHAI-VAN-DON-THAT/);
  assert.doesNotMatch(service, /SPXVN[0-9]{8,}/);
  const settings = read("src/app/settings/page.tsx");
  assert.doesNotMatch(settings, /SPXVN[0-9]{8,}/);
  assert.match(settings, /không phải mã vận/);
});

test("Meta token stays out of URLs; timeouts and uncertain sends", () => {
  const client = read("src/lib/metaFacebookClient.ts");
  assert.doesNotMatch(client, /access_token=/);
  assert.match(client, /Authorization: `Bearer \$\{token\}`/);
  assert.match(client, /AbortSignal\.timeout/);
  assert.match(client, /META_OUTCOME_UNKNOWN/);
  assert.match(client, /sanitizeMetaError/);
  // Paging follows cursors, never paging.next (which embeds the token).
  assert.doesNotMatch(client, /paging\?\.next \|\| null/);

  const exchange = read("src/app/api/facebook/exchange-token/route.ts");
  assert.match(exchange, /AbortSignal\.timeout\(15000\)/);
  const ads = read("src/lib/facebookAdsConfig.ts");
  assert.doesNotMatch(ads, /searchParams\.set\("input_token"/);
  assert.match(ads, /AbortSignal\.timeout\(15000\)/);

  assert.equal(
    sanitizeMetaError(new Error("fail access_token=EAAsecretsecret"), []),
    "fail access_token=[redacted]"
  );
});

test("paging.next token is stripped before following", async () => {
  const seen = [];
  const rows = await collectAccountsPages(
    {
      data: [{ id: "1" }],
      paging: {
        next: "https://graph.facebook.com/v21.0/me/accounts?after=abc&access_token=SECRET",
      },
    },
    async (url) => {
      seen.push(url);
      return { data: [{ id: "2" }] };
    }
  );
  assert.equal(rows.length, 2);
  assert.doesNotMatch(seen[0], /access_token|SECRET/);
  assert.match(seen[0], /after=abc/);
});

test("attachment partial contract: server 207 matches client store", () => {
  const route = read("src/app/api/facebook/send/route.ts");
  assert.match(route, /status: 207/);
  assert.match(route, /partial: true/);
  assert.match(route, /failedAttachments,/);
  assert.match(route, /failedAttachmentIndexes,/);
  assert.match(route, /uncertainAttachmentIndexes/);
  const store = read("src/stores/useCrmStore.ts");
  assert.match(store, /failedAttachments\?: MessageAttachment\[\]/);
  assert.match(store, /failedAttachmentIndexes\?: number\[\]/);
  assert.match(store, /resolvePartialSend\(/);
  // 207 is res.ok, so the store does not throw before reading partial.
  assert.match(store, /if \(!res\.ok \|\| data\?\.success === false\)/);
});

test("AddressPicker never picks the first district for a duplicate ward", () => {
  const picker = read("src/components/orders/AddressPicker.tsx");
  assert.match(picker, /wardDistricts\.length === 1/);
  assert.match(picker, /wardDistricts\.length > 1/);
  assert.match(picker, /không thuộc/);
  assert.match(picker, /matchDistricts\.size === 1/);
  // The old first-match district inference loops are gone.
  assert.doesNotMatch(picker, /Tim xa trong toan tinh cu de biet huyen chua no/);
});

test("SPX clients have timeouts and uncertain classification", () => {
  for (const file of ["src/lib/spxCookieClient.ts", "src/lib/spxClient.ts"]) {
    const src = read(file);
    assert.match(src, /AbortSignal\.timeout/, file);
    assert.match(src, /SPX_OUTCOME_UNKNOWN/, file);
    assert.match(src, /uncertain/, file);
  }
  const route = read("src/app/api/spx/route.ts");
  assert.match(route, /classifySpxPushError/);
  assert.match(route, /spxPushErrorBody/);
  assert.match(route, /isSpxUncertainOutcome/);
});
