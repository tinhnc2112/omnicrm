// Phan biet nguon don Landi vs Facebook (anh yeu cau 24/12/2026):
// bieu tuong don landi khac logo Facebook, cot "Nguon don" trong file
// xuat Excel tach rieng "Landi giavikinhmon", tong hop theo nguon co
// dong Landi rieng. Don Facebook/Zalo/TikTok giu nguyen nhu cu.
// Run: node --test scripts/order-source.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  isLandiOrder,
  orderSourceLabel,
  summarizeOrdersBySource,
} from "../src/lib/orderSource.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// Don landi that (0150): creationSource "landi", the "Landi
// giavikinhmon", nhung channelId la kenh Facebook mac dinh va
// pageName "Landi giavikinhmon.vercel.app".
const landiOrder = {
  code: "0150",
  creationSource: "landi",
  tags: ["Landi giavikinhmon", "Ưu đãi 1 giờ", "Combo hành + tỏi + sả"],
  channelId: "fb_1268198526371807",
  channelName: "Gia vị Kinh Môn",
  pageName: "Landi giavikinhmon.vercel.app",
  codAmount: 138000,
};
const facebookOrder = {
  code: "0148",
  creationSource: "auto_phone_chat",
  tags: [],
  channelId: "fb_1268198526371807",
  channelName: "Gia vị Kinh Môn",
  pageName: "Gia vị Kinh Môn",
  codAmount: 96000,
};

test("nhan dien don landi bang creationSource, fallback the", () => {
  assert.equal(isLandiOrder(landiOrder), true);
  assert.equal(isLandiOrder({ tags: ["Landi giavikinhmon"] }), true);
  assert.equal(isLandiOrder({ creationSource: "LANDI" }), true);
  assert.equal(isLandiOrder(facebookOrder), false);
  assert.equal(isLandiOrder({}), false);
  assert.equal(isLandiOrder(null), false);
});

test("cot Nguon don: landi tach rieng, Facebook giu nguyen", () => {
  assert.equal(orderSourceLabel(landiOrder), "Landi giavikinhmon");
  assert.equal(orderSourceLabel({ tags: ["Landi giavikinhmon"], channelId: "fb_1", pageName: "Gia vị Kinh Môn" }), "Landi giavikinhmon");
  assert.equal(orderSourceLabel(facebookOrder), "Facebook: Gia vị Kinh Môn");
  assert.equal(orderSourceLabel({ channelId: "fb_1" }), "Facebook");
  assert.equal(orderSourceLabel({ channelId: "zalo_1", channelName: "Zalo OA" }), "Zalo");
  assert.equal(orderSourceLabel({ channelId: "tiktok_1" }), "TikTok");
  assert.equal(orderSourceLabel({}), "");
});

test("tong hop theo nguon: dong Landi rieng khoi Facebook", () => {
  const rows = summarizeOrdersBySource([landiOrder, facebookOrder, { ...facebookOrder, code: "0147", codAmount: 50000 }]);
  assert.deepEqual(rows, [
    { source: "Facebook: Gia vị Kinh Môn", orderCount: 2, codTotal: 146000 },
    { source: "Landi giavikinhmon", orderCount: 1, codTotal: 138000 },
  ]);
});

test("giao dien danh sach + chi tiet + xuat Excel dung chung orderSource", () => {
  const ordersPage = read("src/app/orders/page.tsx");
  assert.match(ordersPage, /from "@\/lib\/orderSource\.js"/);
  assert.match(ordersPage, /title="Đơn từ Landi giavikinhmon"/);
  // Bieu tuong don Landi: vong tron cam chu L trang, khong pill chu Landi/globe.
  assert.match(ordersPage, /rounded-full bg-\[#F97316\]/);
  assert.doesNotMatch(ordersPage, /Globe/);
  assert.match(ordersPage, /creationSource=\{o\.creationSource\} tags=\{o\.tags\}/);
  assert.match(ordersPage, /"Nguồn đơn": orderSourceLabel\(o\)/);
  assert.match(ordersPage, /Tong_hop_theo_nguon/);
  const modal = read("src/components/modals/OrderPancakeDetailModal.tsx");
  assert.match(modal, /isLandiOrder\(order\)/);
  assert.match(modal, /LANDI_SOURCE_LABEL/);
});
