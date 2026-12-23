// Ghi chú đơn hàng (anh chốt 23/12/2026):
// - Không cài ghi chú mặc định "Cho khách kiểm hàng" khi tạo đơn ở mọi
//   đường tạo (draft POS/modal dùng emptyDraftOrder, dialog Tạo đơn ở
//   trang Đơn hàng dùng createPrintNote).
// - Đồng kiểm SPX là lựa chọn riêng khi đẩy đơn, mặc định bật, không
//   phụ thuộc ghi chú.
// - Cột Thẻ/Ghi chú: không ghi chú thì trống (không icon); có ghi chú
//   anh điền thì hiện thẳng nội dung desktop + mobile, không icon.
// Run: node --test scripts/order-note-display.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const store = read("src/stores/useCrmStore.ts");
const ordersPage = read("src/app/orders/page.tsx");

test("draft tạo đơn không cài ghi chú mặc định", () => {
  assert.match(store, /printNote: "",/);
  assert.doesNotMatch(store, /printNote: "Cho khách kiểm hàng"/);
});

test("dialog Tạo đơn trang Đơn hàng không cài ghi chú mặc định", () => {
  assert.match(ordersPage, /const \[createPrintNote, setCreatePrintNote\] = useState\(""\);/);
  assert.match(ordersPage, /setCreatePrintNote\(""\);/);
  assert.doesNotMatch(ordersPage, /"Cho khách kiểm hàng"/);
});

test("cột Thẻ/Ghi chú hiện nội dung ghi chú, không icon", () => {
  assert.doesNotMatch(ordersPage, /StickyNote/);
  // Desktop: nội dung ghi chú hiện thẳng, cắt 2 dòng, tooltip toàn văn.
  assert.match(ordersPage, /const noteParts = \[o\.internalNote, o\.printNote\]/);
  assert.match(ordersPage, /line-clamp-2/);
  // Mobile: dòng ghi chú chỉ hiện khi có nội dung.
  assert.match(ordersPage, /const mobileNote = \[o\.internalNote, o\.printNote\]/);
  assert.match(ordersPage, /return mobileNote \? \(/);
});

test("đồng kiểm SPX mặc định bật riêng, không dùng ghi chú", () => {
  assert.match(ordersPage, /Đồng kiểm SPX: mặc định BẬT/);
  const spxRoute = read("src/app/api/spx/route.ts");
  assert.match(spxRoute, /deliverInstruction: order\.printNote \|\| order\.internalNote \|\| undefined/);
});
