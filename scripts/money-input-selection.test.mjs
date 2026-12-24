// Bôi đen chữ + ô tiền (anh chốt 24/12/2026):
// - Bôi đen chữ nền xanh rõ, chữ trắng, không trắng đục khó nhìn.
// - Giảm giá/các mục điền phí không tự chèn thêm số 0 ở cuối: ô tiền
//   bằng 0 phải để trống (chỉ placeholder "0"), bấm vào bôi sẵn toàn bộ
//   để gõ đè; gõ 5/50/500/5000 giữ đúng số đã gõ.
// Run: node --test scripts/money-input-selection.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("bôi đen chữ nền xanh, chữ trắng tương phản cao", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /::selection \{\s*background: #2563eb;\s*color: #ffffff;\s*\}/);
  assert.doesNotMatch(css, /::selection \{\s*background: #e2e8f0;/);
  // Lớp selection: ở layout từng đè CSS chung bằng màu trắng đục.
  const layout = read("src/app/layout.tsx");
  assert.match(layout, /selection:bg-\[#2563eb\] selection:text-white/);
  assert.doesNotMatch(layout, /selection:bg-\[#E8E8ED\]/);
});

const MONEY_FILES = [
  "src/app/orders/page.tsx",
  "src/components/conversations/PosOrderRightColumn.tsx",
  "src/components/modals/CreateOrderDedicatedModal.tsx",
  "src/components/modals/OrderPancakeDetailModal.tsx",
];
// value={...discount/shippingFee/surcharge/transferAmount/carrierFee/unitPrice...}
const MONEY_VALUE = /value=\{([^}]*?(?:[Dd]iscount|[Ss]hippingFee|surcharge|transferAmount|carrierFee|unitPrice)[^}]*?)\}/g;

test("mọi ô tiền bằng 0 để trống, không hiện số 0 thật để dính cuối", () => {
  for (const f of MONEY_FILES) {
    const src = read(f);
    for (const m of src.matchAll(MONEY_VALUE)) {
      assert.match(m[1], /\|\| ""/, `${f}: value={${m[1]}} phải trống khi bằng 0`);
    }
  }
});

test("mọi ô tiền bấm vào là bôi sẵn toàn bộ để gõ đè", () => {
  for (const f of MONEY_FILES) {
    const src = read(f);
    const moneyInputs = [...src.matchAll(MONEY_VALUE)].length;
    const selects = [...src.matchAll(/onFocus=\{\(e\) => e\.currentTarget\.select\(\)\}/g)].length;
    assert.ok(selects >= moneyInputs, `${f}: ${selects} onFocus select < ${moneyInputs} ô tiền`);
  }
});

test("giá nhập/giá bán bằng 0 để trống, không hiện '0 đ' thật", () => {
  const src = read("src/app/products/page.tsx");
  assert.match(src, /value=\{v\.costPrice \? Number\(v\.costPrice\)\.toLocaleString\("vi-VN"\) \+ " đ" : ""\}/);
  assert.match(src, /value=\{v\.price \? Number\(v\.price\)\.toLocaleString\("vi-VN"\) \+ " đ" : ""\}/);
});

test("gõ giảm giá/phí giữ đúng số đã gõ, không chèn 0 cuối", () => {
  // Mô phỏng ô controlled value={amount || ""} + onChange Number(...)||0:
  // bắt đầu trống, gõ từng ký tự, xóa/sửa giữa chừng.
  const type = (start, keys) => {
    let amount = start;
    for (const k of keys) {
      const shown = amount || "";
      const next = k === "⌫" ? String(shown).slice(0, -1) : `${shown}${k}`;
      amount = Number(next) || 0;
    }
    return amount;
  };
  assert.equal(type(0, "5"), 5);
  assert.equal(type(0, "50"), 50);
  assert.equal(type(0, "500"), 500);
  assert.equal(type(0, "5000"), 5000);
  assert.equal(type(0, "20000"), 20000);
  assert.equal(type(5000, "⌫⌫"), 50);
  assert.equal(type(5000, "⌫⌫⌫⌫"), 0);
  assert.equal(type(0, "5⌫7"), 7);
});

test("không ô tiền nào trùng thuộc tính placeholder (lỗi build 24/12)", () => {
  for (const f of [...MONEY_FILES, "src/app/products/page.tsx"]) {
    const src = read(f);
    for (const m of src.matchAll(/<(?:input|Input)\b[^>]*?\/>/gs)) {
      assert.ok((m[0].match(/placeholder=/g) || []).length <= 1, `${f}: trùng placeholder`);
    }
  }
});
