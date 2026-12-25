// Chuyen tab phan hoi ngay (anh bao do tre rat cao 25/12/2026):
// - Co khung cho loading.tsx de bam tab la thay phan hoi ngay.
// - Moi tab tren thanh dieu huong deu prefetch, khong chi 2 tab.
// - Cache router giu tab vua mo (staleTimes) de chuyen qua lai nhanh.
// - Du lieu trang Don hang duoc tai truoc luc ranh; mo tab tai ngay
//   lan dau, khong cho debounce.
// Run: node --test scripts/tab-switch-perf.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("co khung cho khi chuyen tab", () => {
  const loading = read("src/app/loading.tsx");
  assert.match(loading, /export default function Loading/);
  assert.match(loading, /animate-pulse/);
});

test("moi tab dieu huong deu prefetch", () => {
  for (const f of [
    "src/components/layout/AppNavbar.tsx",
    "src/components/layout/MobileTabBar.tsx",
  ]) {
    const src = read(f);
    assert.match(src, /prefetch=\{true\}/, f);
    assert.doesNotMatch(src, /prefetch=\{item\.href ===/, f);
  }
});

test("cache router giu tab vua mo", () => {
  const cfg = read("next.config.mjs");
  assert.match(cfg, /staleTimes:\s*\{\s*dynamic: 30,\s*static: 180,\s*\}/);
});

test("tai truoc du lieu don hang va mo tab khong cho debounce", () => {
  const nav = read("src/components/layout/AppNavbar.tsx");
  assert.match(nav, /fetchOrdersPage\(\{ page: 1, pageSize: 50 \}\)/);
  assert.match(nav, /lastOrdersPrefetchAt/);
  const orders = read("src/app/orders/page.tsx");
  assert.match(orders, /ordersFirstLoadRef/);
});
