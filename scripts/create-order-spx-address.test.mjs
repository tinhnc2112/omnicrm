import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("create order screens hide sent-address suggestions but keep auto-fill", () => {
  const pos = read("src/components/conversations/PosOrderRightColumn.tsx");
  const modal = read("src/components/modals/CreateOrderDedicatedModal.tsx");
  for (const source of [pos, modal]) {
    assert.doesNotMatch(source, /Địa chỉ khách đã gửi|Đóng gợi ý|AddressCandidateList/);
    assert.match(source, /extractAddressCandidates/);
  }
  assert.match(pos, />\s*Tạo đơn \{/);
  assert.doesNotMatch(pos, /Tạo đơn POS/);
});

test("SPX routing validates location ids and uncertain fuzzy results", () => {
  const cookieClient = read("src/lib/spxCookieClient.ts");
  assert.match(cookieClient, /parent_id/);
  assert.match(cookieClient, /sameAddressUnitName/);
  assert.match(cookieClient, /address_uncertain_tag/);
  assert.match(cookieClient, /buildSpxDeliverFallbackPayload/);
  const officialClient = read("src/lib/spxClient.ts");
  assert.match(officialClient, /normalizeSpxOfficialAddress/);
  assert.match(officialClient, /addressVersion: 2/);
});
