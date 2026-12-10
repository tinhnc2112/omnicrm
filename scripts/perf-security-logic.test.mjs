import test from "node:test";
import assert from "node:assert/strict";
import { csvCell, csvRow } from "../src/lib/csvExport.ts";
import {
  dashboardMetrics,
  isCodCollectable,
  orderStatusLabel,
  reconciliationSummary,
} from "../src/lib/reportMetrics.ts";
import {
  parseCustomerIds,
  parsePagination,
  sanitizeCustomerPatch,
} from "../src/lib/customerApiLogic.ts";
import { fetchWithAllowedRedirects } from "../src/lib/audioProxyFetch.ts";
import {
  classifyQuoteMessage,
  markDuplicateQuoteCandidates,
  paginateQuoteCandidates,
  psidSnapshotStillCurrent,
} from "../src/lib/quoteFollowUpLogic.ts";

// ---- CSV formula injection ----
test("csv cells neutralise spreadsheet formulas from user text", () => {
  assert.equal(csvCell("=HYPERLINK(\"http://evil\")"), `"'=HYPERLINK(""http://evil"")"`);
  assert.equal(csvCell("  +2+2"), `"'  +2+2"`);
  assert.equal(csvCell("@SUM(A1:A9)"), `"'@SUM(A1:A9)"`);
  assert.equal(csvCell("-2+3"), `"'-2+3"`);
  assert.equal(csvCell("\t=cmd"), `"'\t=cmd"`);
});

test("csv cells keep plain data readable", () => {
  assert.equal(csvCell("Bột tỏi 100g"), `"Bột tỏi 100g"`);
  assert.equal(csvCell("+84901234567"), `"+84901234567"`);
  assert.equal(csvCell(-5), `"-5"`);
  assert.equal(csvCell('nói "xin chào"'), `"nói ""xin chào"""`);
  assert.equal(csvRow(["a", 1, null]), `"a","1",""`);
});

// ---- Dashboard / reconciliation formulas ----
const orders = [
  { status: "DELIVERED", paymentMethod: "COD", totalAmount: 100, codAmount: 100, carrierFee: 30, reconciled: false },
  { status: "PAID", paymentMethod: "BANK_TRANSFER", totalAmount: 200, codAmount: 0, reconciled: false },
  { status: "CANCELLED", paymentMethod: "COD", totalAmount: 999, codAmount: 999 },
  { status: "RETURNED", paymentMethod: "COD", totalAmount: 500, codAmount: 500 },
  { status: "SHIPPED", paymentMethod: "COD", totalAmount: 300, codAmount: 300 },
  { status: "NEW", paymentMethod: "COD", totalAmount: 50, codAmount: 50 },
];

test("dashboard revenue excludes cancelled/returned/in-flight orders", () => {
  const m = dashboardMetrics(orders);
  assert.equal(m.recognisedRevenue, 300);
  assert.equal(m.revenueOrderCount, 2);
  assert.equal(m.pipelineValue, 350);
  assert.equal(m.deliveredOrders, 2);
  assert.equal(m.returnedOrders, 1);
  // final = delivered+paid+returned+cancelled = 4 -> 50%
  assert.equal(m.successRate, 50);
  // shipped outcomes = delivered+paid+returned = 3 -> 33.3%
  assert.equal(m.returnRate, 33.3);
});

test("dashboard rates are null (not 100%) with no final orders", () => {
  const m = dashboardMetrics([{ status: "NEW", totalAmount: 10 }]);
  assert.equal(m.successRate, null);
  assert.equal(m.returnRate, null);
  assert.equal(m.recognisedRevenue, 0);
});

test("status labels are exact, never a generic processing label", () => {
  assert.equal(orderStatusLabel("CANCELLED"), "Đã hủy");
  assert.equal(orderStatusLabel("PAID"), "Đã thanh toán");
  assert.equal(orderStatusLabel("RETURNED"), "Đã hoàn");
});

test("reconciliation uses one COD scope for every figure", () => {
  const summary = reconciliationSummary([
    ...orders,
    { status: "DELIVERED", paymentMethod: "COD", codAmount: 400, carrierFee: 40, reconciled: true },
    { status: "DELIVERED", paymentMethod: "BANK_TRANSFER", codAmount: 777, reconciled: true },
  ]);
  assert.equal(summary.codPending, 100);
  assert.equal(summary.codDone, 400);
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.doneCount, 1);
  assert.equal(summary.shipFeePending, 30);
  assert.equal(summary.shipFeeTotal, 70);
  // pending COD minus pending fees only (not total fees)
  assert.equal(summary.expectedNetPending, 70);
  assert.equal(isCodCollectable({ status: "DELIVERED", paymentMethod: "COD" }), true);
  assert.equal(isCodCollectable({ status: "SHIPPED", paymentMethod: "COD" }), false);
  assert.equal(isCodCollectable({ status: "DELIVERED", paymentMethod: "BANK_TRANSFER" }), false);
});

// ---- Customers API validation / pagination ----
test("pagination is clamped server-side", () => {
  assert.deepEqual(parsePagination(new URLSearchParams("")), { limit: 200, offset: 0 });
  assert.deepEqual(parsePagination(new URLSearchParams("limit=99999&offset=-3")), {
    limit: 500,
    offset: 0,
  });
  assert.deepEqual(parsePagination(new URLSearchParams("limit=abc&offset=10")), {
    limit: 200,
    offset: 10,
  });
});

test("customer ids list is bounded and de-duplicated", () => {
  assert.deepEqual(parseCustomerIds(new URLSearchParams("ids=a,b,a, c ")), ["a", "b", "c"]);
  const many = Array.from({ length: 300 }, (_, i) => `id${i}`).join(",");
  assert.equal(parseCustomerIds(new URLSearchParams(`ids=${many}`)).length, 200);
});

test("client cannot write customer aggregates or unknown fields", () => {
  for (const field of ["totalOrders", "totalSpent", "returnRate"]) {
    const result = sanitizeCustomerPatch({ [field]: 123 });
    assert.equal(result.ok, false, field);
  }
  assert.equal(sanitizeCustomerPatch({ fbUserPsid: "x" }).ok, false);
  assert.equal(sanitizeCustomerPatch({ name: 42 }).ok, false);
  assert.equal(sanitizeCustomerPatch({ notes: "x".repeat(5001) }).ok, false);
  assert.equal(sanitizeCustomerPatch({ isBlacklisted: "yes" }).ok, false);
  assert.equal(sanitizeCustomerPatch(null).ok, false);
});

test("valid customer patch passes with null-clearing semantics", () => {
  const result = sanitizeCustomerPatch({
    name: "Chị Lan",
    phone: "",
    notes: "khách quen",
    isBlacklisted: false,
  });
  assert.equal(result.ok, true);
  assert.equal(result.data.name, "Chị Lan");
  assert.equal(result.data.phone, null);
  assert.equal(result.data.notes, "khách quen");
});

// ---- Audio proxy SSRF redirect handling ----
const isAllowed = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.endsWith(".fbcdn.net");
  } catch {
    return false;
  }
};

test("redirect to a disallowed host is never fetched", async () => {
  const fetched = [];
  const fetchImpl = async (url) => {
    fetched.push(url);
    return new Response(null, {
      status: 302,
      headers: { location: "http://169.254.169.254/latest/meta-data" },
    });
  };
  const result = await fetchWithAllowedRedirects("https://scontent.fbcdn.net/a.ogg", {
    isAllowedUrl: isAllowed,
    fetchImpl,
  });
  assert.equal(result, null);
  assert.deepEqual(fetched, ["https://scontent.fbcdn.net/a.ogg"]);
});

test("allowed redirect chain is followed hop by hop", async () => {
  const fetched = [];
  const fetchImpl = async (url) => {
    fetched.push(url);
    if (url.includes("first")) {
      return new Response(null, {
        status: 302,
        headers: { location: "https://video.fbcdn.net/final.ogg" },
      });
    }
    return new Response("audio", { status: 200 });
  };
  const result = await fetchWithAllowedRedirects("https://scontent.fbcdn.net/first.ogg", {
    isAllowedUrl: isAllowed,
    fetchImpl,
  });
  assert.equal(result.status, 200);
  assert.equal(fetched.length, 2);
});

test("disallowed initial URL and redirect loops return null", async () => {
  let calls = 0;
  const loop = async () => {
    calls += 1;
    return new Response(null, {
      status: 302,
      headers: { location: "https://scontent.fbcdn.net/loop.ogg" },
    });
  };
  assert.equal(
    await fetchWithAllowedRedirects("https://evil.example/a.ogg", {
      isAllowedUrl: isAllowed,
      fetchImpl: loop,
    }),
    null
  );
  assert.equal(calls, 0);
  assert.equal(
    await fetchWithAllowedRedirects("https://scontent.fbcdn.net/loop.ogg", {
      isAllowedUrl: isAllowed,
      fetchImpl: loop,
      maxRedirects: 2,
    }),
    null
  );
  assert.equal(calls, 3);
});

// ---- Quote follow-up false positives / duplicates / PSID ----
test("shipping-only and non-price 'gia' messages are not quotes", () => {
  assert.equal(classifyQuoteMessage("Phí ship 30k, tổng 75k ạ").isQuote, false);
  assert.equal(classifyQuoteMessage("Tham gia nhóm, hũ này 45k").isQuote, false);
  assert.equal(classifyQuoteMessage("Gia đình mình thường mua hũ 45k").isQuote, false);
  assert.equal(classifyQuoteMessage("Giá hũ 100g là 45k ạ").isQuote, true);
  assert.equal(classifyQuoteMessage("Em gửi bảng giá ạ").isQuote, true);
});

test("duplicate person across records/pages is excluded once", () => {
  const candidates = [
    { customerId: "c1", pageId: "p1", recipientPsid: "ps1", phone: "0901234567", status: "ELIGIBLE_24H", eligibleNow: true, reason: "" },
    { customerId: "c2", pageId: "p2", recipientPsid: "ps2", phone: "+84 901 234 567", status: "ELIGIBLE_24H", eligibleNow: true, reason: "" },
    { customerId: "c3", pageId: "p1", recipientPsid: "ps1", phone: null, status: "ELIGIBLE_24H", eligibleNow: true, reason: "" },
    { customerId: "c4", pageId: "p1", recipientPsid: "ps9", phone: "0919999999", status: "ELIGIBLE_24H", eligibleNow: true, reason: "" },
  ];
  const kept = markDuplicateQuoteCandidates(candidates);
  assert.equal(kept, 2);
  assert.equal(candidates[0].status, "ELIGIBLE_24H");
  assert.equal(candidates[1].status, "EXCLUDED");
  assert.equal(candidates[2].status, "EXCLUDED");
  assert.equal(candidates[3].status, "ELIGIBLE_24H");
});

test("psid snapshot must still be the current psid", () => {
  assert.equal(psidSnapshotStillCurrent("ps1", "ps1"), true);
  assert.equal(psidSnapshotStillCurrent("ps1", "ps2"), false);
  assert.equal(psidSnapshotStillCurrent("", "ps1"), false);
  assert.equal(psidSnapshotStillCurrent("ps1", null), false);
});

test("candidate pagination clamps limit and reports hasMore", () => {
  const items = Array.from({ length: 250 }, (_, i) => i);
  const page = paginateQuoteCandidates(items, 200, 200);
  assert.equal(page.items.length, 50);
  assert.equal(page.total, 250);
  assert.equal(page.hasMore, false);
  assert.equal(paginateQuoteCandidates(items, 99999, 0).limit, 1000);
  assert.equal(paginateQuoteCandidates(items).items.length, 250);
});
