import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  dashboardMetrics,
  dashboardMetricsFromStatusGroups,
  reconciliationFromAggregates,
  reconciliationSummary,
} from "../src/lib/reportMetrics.ts";
import {
  classifyQuoteMessage,
  messageMatchesQuoteDbHints,
  quoteMessageDbContentFilter,
} from "../src/lib/quoteFollowUpLogic.ts";
import { resolvePartialSend } from "../src/lib/messageSendPartialLogic.ts";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

// ---- Summary aggregates match the per-order formulas ----
const orders = [
  { status: "DELIVERED", paymentMethod: "COD", totalAmount: 100, codAmount: 100, carrierFee: 30, reconciled: false },
  { status: "PAID", paymentMethod: "BANK_TRANSFER", totalAmount: 200, codAmount: 0, reconciled: false },
  { status: "CANCELLED", paymentMethod: "COD", totalAmount: 999, codAmount: 999 },
  { status: "RETURNED", paymentMethod: "COD", totalAmount: 500, codAmount: 500 },
  { status: "SHIPPED", paymentMethod: "COD", totalAmount: 300, codAmount: 300 },
  { status: "NEW", paymentMethod: "COD", totalAmount: 50, codAmount: 50 },
  { status: "DELIVERED", paymentMethod: "COD", totalAmount: 400, codAmount: 400, shippingFee: 25, reconciled: true },
];

test("dashboard metrics from status groups equal per-order metrics", () => {
  const groups = new Map();
  for (const o of orders) {
    const g = groups.get(o.status) || { status: o.status, count: 0, totalAmount: 0, codAmount: 0 };
    g.count += 1;
    g.totalAmount += o.totalAmount;
    g.codAmount += o.codAmount;
    groups.set(o.status, g);
  }
  assert.deepEqual(
    dashboardMetricsFromStatusGroups([...groups.values()]),
    dashboardMetrics(orders)
  );
});

test("reconciliation from aggregates equals per-order summary (fee fallback exact)", () => {
  // Server splits COD DELIVERED/PAID by reconciled x carrierFee presence.
  const rows = [
    { reconciled: false, count: 1, codAmount: 100, fee: 30 },
    { reconciled: true, count: 1, codAmount: 400, fee: 25 },
  ];
  assert.deepEqual(reconciliationFromAggregates(rows), reconciliationSummary(orders));
});

// ---- Quote DB hint filter is a superset of classification ----
const quoteSamples = [
  "Em gửi bảng giá: hũ 100g 45.000đ, hũ 200g 80.000đ ạ.",
  "Bột tỏi 100g: 45k, 200g: 80k ạ",
  "Giá hũ 100g là 45k ạ",
  "Em gửi bảng giá ạ",
  "Em gửi bang gia ạ",
  "Hũ 100g 45.500, hũ 200g 80.500 ạ",
  "Giá combo 1,2 triệu ạ",
  "Giá 45 nghìn một hũ ạ",
  "Giá bán 500đ ạ",
  "gia ben em 45000 vnd a",
  "Bột hành giá 45k",
];
const nonQuoteSamples = [
  "Cảm ơn chị, em kiểm tra kho rồi báo lại ạ",
  "Đơn hàng của mình tổng thanh toán 138.000đ, thu COD khi giao.",
  "Phí ship 30k, tổng 75k ạ",
];

test("every classified quote matches the DB hint filter", () => {
  for (const sample of quoteSamples) {
    assert.equal(classifyQuoteMessage(sample).isQuote, true, sample);
    assert.equal(messageMatchesQuoteDbHints(sample), true, sample);
  }
});

test("hint filter narrows plain agent chatter out of the scan", () => {
  assert.equal(messageMatchesQuoteDbHints(nonQuoteSamples[0]), false);
  const filter = quoteMessageDbContentFilter();
  assert.ok(filter.OR.length > 10);
  assert.ok(filter.OR.every((entry) => entry.content.mode === "insensitive"));
});

// ---- 207 partial attachment contract (client) ----
const atts = [{ url: "a" }, { url: "b" }, { url: "c" }];
const resolve = (status, data, extra = {}) =>
  resolvePartialSend({
    status,
    data,
    sentAttachments: atts,
    retryAttachmentsOnly: false,
    hasText: true,
    hasServerMessage: false,
    ...extra,
  });

test("207 with failedAttachmentIndexes maps back to sent files", () => {
  const r = resolve(207, { success: true, partial: true, failedAttachmentIndexes: [1] });
  assert.equal(r.isPartial, true);
  assert.deepEqual(r.failedAttachments, [{ url: "b" }]);
  assert.equal(r.unknownFailed, false);
});

test("207 with failedAttachments uses them verbatim", () => {
  const r = resolve(207, { success: true, partial: true, failedAttachments: [{ url: "c" }] });
  assert.deepEqual(r.failedAttachments, [{ url: "c" }]);
});

test("207 without failure detail is partial-unknown, never clean sent", () => {
  const r = resolve(207, { success: true });
  assert.equal(r.isPartial, true);
  assert.equal(r.unknownFailed, true);
  assert.deepEqual(r.failedAttachments, []);
});

test("legacy short attachmentResults implies the tail failed", () => {
  const r = resolve(200, { success: true, attachmentResults: [{}, {}] });
  assert.equal(r.isPartial, true);
  assert.deepEqual(r.failedAttachments, [{ url: "c" }]);
});

test("clean 200 with all attachments is not partial", () => {
  const r = resolve(200, { success: true, attachmentResults: [{}, {}, {}] });
  assert.equal(r.isPartial, false);
});

// ---- Wiring: no full-order load on dashboard/reports, bounded GET ----
test("dashboard/reports use summary endpoint, not fetchOrders", () => {
  for (const page of ["src/app/dashboard/page.tsx", "src/app/reports/page.tsx"]) {
    const src = read(page);
    assert.equal(src.includes("fetchOrders()"), false, page);
    assert.ok(src.includes("fetchOrdersSummary"), page);
  }
  assert.ok(read("src/app/reports/page.tsx").includes("pageSize: \"200\""));
});

test("GET /api/orders has no unbounded branch; summary uses aggregates", () => {
  const route = read("src/app/api/orders/route.ts");
  assert.equal(route.includes("getOrders()"), false);
  assert.ok(route.includes("getOrdersPage(query)"));
  const summary = read("src/lib/ordersSummary.ts");
  assert.ok(summary.includes("groupBy"));
  assert.ok(summary.includes("aggregate"));
  assert.ok(summary.includes("take: safeRecent"));
  assert.ok(read("src/app/api/orders/summary/route.ts").includes("getOrdersSummary"));
});

test("getStoredFacebookData full-store loader is gone", () => {
  const src = read("src/lib/realConversationsStore.ts");
  assert.equal(src.includes("getStoredFacebookData"), false);
  assert.equal(src.includes("StoredFacebookData"), false);
});

test("quote scan applies the DB hint filter before the 50k cap", () => {
  const src = read("src/lib/quoteFollowUp.ts");
  assert.ok(src.includes("quoteMessageDbContentFilter()"));
  assert.ok(src.includes("MAX_AGENT_MESSAGES_SCANNED + 1"));
});
