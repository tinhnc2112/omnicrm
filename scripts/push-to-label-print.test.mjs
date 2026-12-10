// Push-to-carrier must go straight to SPX label printing, and the print
// modal must not list per-order tracking/sort/print-count lines outside
// the label itself. Static checks: no real orders are pushed or printed.
// Run: node --test scripts/push-to-label-print.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("full push success opens label print directly", () => {
  const page = read("src/app/orders/page.tsx");
  assert.match(page, /result\.pushed\.length > 0 && result\.blocked\.length === 0/);
  assert.match(page, /openPushedLabelPrint\(targets\)/);
  assert.match(page, /In nhãn \{pushResult\.pushed\.length\} đơn thành công/);
});

test("pushed label targets use paginated cache and fresh tracking code", () => {
  const page = read("src/app/orders/page.tsx");
  const store = read("src/stores/useCrmStore.ts");
  assert.match(page, /Object\.values\(state\.ordersById\)/);
  assert.match(page, /state\.ordersPageItems/);
  assert.doesNotMatch(page, /const fresh = useCrmStore\.getState\(\)\.orders/);
  assert.match(store, /trackingByOrderId\.set\(id, trackingNo\)/);
  assert.match(store, /trackingCode:/);
});

test("print modal has no per-order info lines outside the label", () => {
  const modal = read("src/components/modals/SpxLabelPrintModal.tsx");
  assert.doesNotMatch(modal, /Đây sẽ là lần in thứ/);
  assert.doesNotMatch(modal, /Mã phân loại:/);
  assert.doesNotMatch(modal, /Đơn \{m\.code\} — Mã vận đơn/);
});
