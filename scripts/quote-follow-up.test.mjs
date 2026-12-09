import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyQuoteMessage,
  decideQuoteCandidate,
} from "../src/lib/quoteFollowUpLogic.ts";

const now = new Date("2026-12-09T04:00:00.000Z");
const baseFacts = {
  hasPsid: true,
  isBlacklisted: false,
  hasOpenOrder: false,
  hasDeliveredOrder: false,
  hasPurchaseAfterQuote: false,
  lastCustomerAt: new Date(now.getTime() - 60 * 60 * 1000),
  lastCampaignSentAt: null,
};

test("explicit price list with amounts is a quote", () => {
  const result = classifyQuoteMessage(
    "Em gửi bảng giá: hũ 100g 45.000đ, hũ 200g 80.000đ ạ."
  );
  assert.equal(result.isQuote, true);
  assert.equal(result.amountCount, 2);
});

test("two product amounts without explicit phrase are a quote", () => {
  assert.equal(
    classifyQuoteMessage("Bột tỏi 100g: 45k, 200g: 80k ạ").isQuote,
    true
  );
});

test("order total and shipping notice are not quotes", () => {
  assert.equal(
    classifyQuoteMessage("Đơn hàng của mình tổng thanh toán 138.000đ, thu COD khi giao.").isQuote,
    false
  );
  assert.equal(
    classifyQuoteMessage("Cập nhật vận chuyển: đã giao thành công.").isQuote,
    false
  );
});

test("phone-like digits and weights alone are not quotes", () => {
  assert.equal(classifyQuoteMessage("Hũ 100g và hũ 200g ạ").isQuote, false);
  assert.equal(classifyQuoteMessage("Số của shop là 0901234567").isQuote, false);
});

test("candidate inside 24h with no purchase is eligible", () => {
  assert.equal(decideQuoteCandidate(baseFacts, now).status, "ELIGIBLE_24H");
});

test("candidate outside 24h is not eligible for a normal message", () => {
  const result = decideQuoteCandidate(
    { ...baseFacts, lastCustomerAt: new Date(now.getTime() - 25 * 60 * 60 * 1000) },
    now
  );
  assert.equal(result.status, "OUTSIDE_24H");
  assert.equal(result.eligibleNow, false);
});

test("purchase after quote, open order, delivered order and cooldown exclude", () => {
  assert.equal(
    decideQuoteCandidate({ ...baseFacts, hasPurchaseAfterQuote: true }, now).status,
    "EXCLUDED"
  );
  assert.equal(
    decideQuoteCandidate({ ...baseFacts, hasOpenOrder: true }, now).status,
    "EXCLUDED"
  );
  assert.equal(
    decideQuoteCandidate({ ...baseFacts, hasDeliveredOrder: true }, now).status,
    "EXCLUDED"
  );
  assert.equal(
    decideQuoteCandidate(
      { ...baseFacts, lastCampaignSentAt: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
      now
    ).status,
    "COOLDOWN"
  );
});
