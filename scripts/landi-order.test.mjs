// Nhan don tu landi Gia vi Kinh Mon (anh chot 24/12/2026 day don ve
// OmniCRM): gia tinh lai phia server khop bang gia/combo/giam/ship
// tren landi, CORS chi 2 domain landi, ghi chu trong, khong day SPX.
// Run: node --test scripts/landi-order.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  matchCatalogJar,
  normalizeLandiPhone,
  priceLandiOrder,
} from "../src/lib/landiOrderLogic.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const base = {
  name: "Nguyễn Thị Lan",
  phone: "0912 345 678",
  address: "Số 1 đường A, xã B, huyện C, tỉnh D",
  promoActive: true,
};
const price = (items, promoActive = true) =>
  priceLandiOrder({ ...base, promoActive, items });

test("gia combo trong gio uu dai khop landi", () => {
  assert.equal(price([{ type: "combo", key: "hanhtoi", qty: 1 }]).totalAmount, 116000);
  assert.equal(price([{ type: "combo", key: "hanhtoisa", qty: 1 }]).totalAmount, 138000);
  assert.equal(price([{ type: "combo", key: "bepnha5", qty: 1 }]).totalAmount, 215000);
  assert.equal(price([{ type: "combo", key: "giadinh4", qty: 1 }]).totalAmount, 258000);
  assert.equal(price([{ type: "combo", key: "du8", qty: 1 }]).totalAmount, 368000);
});

test("combo 4 hu + combo 5 hu = 473.000, khong giam hai lan", () => {
  const r = price([
    { type: "combo", key: "giadinh4", qty: 1 },
    { type: "combo", key: "bepnha5", qty: 1 },
  ]);
  assert.equal(r.totalAmount, 473000);
  assert.equal(r.subtotal - r.discount + r.shippingFee, r.totalAmount);
});

test("het gio uu dai: combo va hu le ve gia thuong", () => {
  assert.equal(price([{ type: "combo", key: "hanhtoisa", qty: 1 }], false).totalAmount, 168000);
  assert.equal(price([{ type: "combo", key: "giadinh4", qty: 1 }], false).totalAmount, 358000);
  assert.equal(price([{ type: "jar", id: "hanh", size: 200, qty: 1 }], false).totalAmount, 127000);
});

test("ship: duoi 300g phi 20.000, tu 300g mien phi (anh chot 24/12/2026)", () => {
  const one = price([{ type: "jar", id: "hanh", size: 100, qty: 1 }]);
  assert.equal(one.shippingFee, 20000);
  assert.equal(one.totalAmount, 70000);
  assert.equal(price([{ type: "jar", id: "hanh", size: 200, qty: 1 }]).shippingFee, 20000);
  // Gio 200g (combo hanh + toi 96.000) van chiu ship 20.000.
  const combo200 = price([{ type: "combo", key: "hanhtoi", qty: 1 }]);
  assert.equal(combo200.grams, 200);
  assert.equal(combo200.shippingFee, 20000);
  assert.equal(combo200.totalAmount, 116000);
  // Gio 300g (combo 3 hu 138.000) mien phi ship.
  const combo300 = price([{ type: "combo", key: "hanhtoisa", qty: 1 }]);
  assert.equal(combo300.grams, 300);
  assert.equal(combo300.shippingFee, 0);
  assert.equal(combo300.totalAmount, 138000);
});

test("giam mot muc cao nhat: 5 hu 100g -20k, 4 hu 200g -50k, du 8 loai -50k", () => {
  assert.equal(price([{ type: "jar", id: "hanh", size: 100, qty: 5 }]).totalAmount, 230000);
  assert.equal(price([{ type: "jar", id: "hanh", size: 200, qty: 4 }]).totalAmount, 278000);
  const eight = ["hanh","toi","ot","sa","nghe","gung","rieng","tieu"]
    .map((id) => ({ type: "jar", id, size: 100, qty: 1 }));
  assert.equal(price(eight).totalAmount, 368000);
});

test("validate ten/SDT/dia chi/gio hang", () => {
  assert.equal(normalizeLandiPhone("+84 912 345 678"), "0912345678");
  assert.equal(priceLandiOrder({ ...base, phone: "123", items: [{ type: "jar", id: "hanh", size: 100, qty: 1 }] }).ok, false);
  assert.equal(priceLandiOrder({ ...base, name: "A", items: [{ type: "jar", id: "hanh", size: 100, qty: 1 }] }).ok, false);
  assert.equal(priceLandiOrder({ ...base, address: "ngan", items: [{ type: "jar", id: "hanh", size: 100, qty: 1 }] }).ok, false);
  assert.equal(price([]).ok, false);
  assert.equal(price([{ type: "jar", id: "hanh", size: 500, qty: 1 }]).ok, false);
  assert.equal(price([{ type: "combo", key: "khong-co", qty: 1 }]).ok, false);
});

test("khop san pham danh muc theo loai bot + khoi luong + ton kho", () => {
  const products = [
    { id: "p1", name: "HANH", sku: "h1", weightGrams: 100, isActive: true,
      variants: [{ id: "v1", name: "Hộp 100g", sku: "h1-100", weightGrams: 100 },
                 { id: "v2", name: "Hộp 200g", sku: "h1-200", weightGrams: 200 }] },
    { id: "p2", name: "Bột giềng", sku: "R1", weightGrams: 100, isActive: true, variants: [] },
  ];
  const inv = [{ productId: "p1", variantId: "v2", availableStock: 10 }];
  const m = matchCatalogJar(products, inv, { id: "hanh", size: 200, qty: 1 });
  assert.equal(m.product.id, "p1");
  assert.equal(m.variant.id, "v2");
  assert.equal(matchCatalogJar(products, inv, { id: "rieng", size: 100, qty: 1 }).product.id, "p2");
  assert.equal(matchCatalogJar(products, inv, { id: "tieu", size: 100, qty: 1 }), null);
});

test("route cong khai: CORS 2 domain, honeypot, rate-limit, ghi chu trong", () => {
  const route = read("src/app/api/public/landi-order/route.ts");
  assert.match(route, /https:\/\/giavikinhmon\.vercel\.app/);
  assert.match(route, /https:\/\/givikinhmon\.vercel\.app/);
  assert.match(route, /website/);
  assert.match(route, /rateLimited/);
  assert.match(route, /creationSource: "landi"/);
  assert.match(route, /internalNote: null/);
  assert.match(route, /printNote: null/);
  assert.doesNotMatch(route, /Cho khách kiểm hàng/);
  const mw = read("src/middleware.ts");
  assert.equal(mw.split('"/api/public/landi-order"').length - 1, 2);
});
