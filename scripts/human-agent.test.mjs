import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildMessengerMessagePayload,
  decideMessengerSend,
  getMessengerReplyWindow,
} from "../src/lib/humanAgentLogic.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const HOUR = 60 * 60 * 1000;
const now = Date.parse("2026-12-12T08:00:00+07:00");

test("reply window boundaries are 24 hours and 7 days", () => {
  assert.equal(getMessengerReplyWindow(now - 24 * HOUR, now).status, "WITHIN_24H");
  assert.equal(
    getMessengerReplyWindow(now - 24 * HOUR - 1, now).status,
    "HUMAN_AGENT_ELIGIBLE"
  );
  assert.equal(
    getMessengerReplyWindow(now - 7 * 24 * HOUR, now).status,
    "HUMAN_AGENT_ELIGIBLE"
  );
  assert.equal(getMessengerReplyWindow(now - 7 * 24 * HOUR - 1, now).status, "EXPIRED_7D");
  assert.equal(getMessengerReplyWindow(null, now).status, "UNKNOWN");
});

test("human agent requires explicit manual staff confirmation", () => {
  const lastCustomerAt = now - 48 * HOUR;
  assert.equal(decideMessengerSend({ lastCustomerAt, now }).allowed, false);
  assert.equal(
    decideMessengerSend({
      lastCustomerAt,
      now,
      requestedHumanAgent: true,
      manualHumanReply: false,
    }).allowed,
    false
  );
  assert.deepEqual(
    decideMessengerSend({
      lastCustomerAt,
      now,
      requestedHumanAgent: true,
      manualHumanReply: true,
    }).mode,
    "HUMAN_AGENT"
  );
  assert.equal(
    decideMessengerSend({
      lastCustomerAt: now - HOUR,
      now,
      requestedHumanAgent: true,
      manualHumanReply: true,
    }).mode,
    "RESPONSE"
  );
});

test("payload uses MESSAGE_TAG HUMAN_AGENT and preserves quote reply", () => {
  assert.deepEqual(
    buildMessengerMessagePayload({
      recipientPsid: "123",
      mode: "HUMAN_AGENT",
      replyToMid: "mid.1",
      message: { text: "Em kiểm tra lại giúp chị ạ" },
    }),
    {
      recipient: { id: "123" },
      messaging_type: "MESSAGE_TAG",
      tag: "HUMAN_AGENT",
      reply_to: { mid: "mid.1" },
      message: { text: "Em kiểm tra lại giúp chị ạ" },
    }
  );
});

test("send route enforces staff session, DB window and retired tag removal", () => {
  const route = read("src/app/api/facebook/send/route.ts");
  const meta = read("src/lib/metaFacebookClient.ts");
  assert.match(route, /verifySession/);
  assert.match(route, /latestCustomerMessage/);
  assert.match(route, /decideMessengerSend/);
  assert.match(route, /RETIRED_MESSAGE_TAG/);
  assert.match(route, /sendHumanAgentMessage/);
  assert.match(route, /humanAgent: sendMode === "HUMAN_AGENT"/);
  assert.doesNotMatch(meta, /POST_PURCHASE_UPDATE|sendOrderUpdateMessage/);
  assert.match(meta, /mode: "HUMAN_AGENT"/);
});

test("UI shows window, blocks quick replies after 24h and uncertain retry", () => {
  const ui = read("src/components/conversations/ChatMiddleColumn.tsx");
  const store = read("src/stores/useCrmStore.ts");
  assert.match(ui, /cửa sổ Human Agent 7 ngày/);
  assert.match(ui, /Tôi tự soạn và gửi tay tin này cho khách/);
  assert.match(ui, /không dùng mẫu trả lời nhanh/);
  assert.match(ui, /Tin cuối của khách đã quá 7 ngày/);
  assert.match(store, /manualHumanReply: msg\.sendAsHumanAgent/);
  assert.match(store, /msg\.sendUncertain\) return/);
});
