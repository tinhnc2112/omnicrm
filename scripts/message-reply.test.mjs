import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildMetaReplyTo,
  extractReplyToMid,
  extractReplyToText,
  replySnapshotFromMessage,
} from "../src/lib/messageReplyLogic.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Meta reply_to payload uses top-level mid", () => {
  assert.deepEqual(buildMetaReplyTo("mid.123"), { reply_to: { mid: "mid.123" } });
  assert.deepEqual(buildMetaReplyTo(""), {});
  assert.equal(extractReplyToMid({ mid: "mid.456", is_self_reply: false }), "mid.456");
  assert.equal(extractReplyToText({ mid: "mid.456", text: "200g gừng" }), "200g gừng");
});

test("snapshot requires a real external message id", () => {
  assert.equal(replySnapshotFromMessage({ id: "temp", content: "hi" }), null);
  assert.deepEqual(
    replySnapshotFromMessage({
      id: "mid.1",
      externalMsgId: "mid.1",
      content: "200g gừng bột và 100g gừng bột",
      senderName: "Khách",
    }),
    {
      messageId: "mid.1",
      externalMsgId: "mid.1",
      content: "200g gừng bột và 100g gừng bột",
      senderName: "Khách",
    }
  );
});

test("send route validates quoted message belongs to conversation/page/recipient", () => {
  const route = read("src/app/api/facebook/send/route.ts");
  assert.match(route, /replyToMessageId/);
  assert.match(route, /conversation\.channel\?\.externalId !== pageId/);
  assert.match(route, /senderType: "CUSTOMER"/);
  assert.match(route, /externalMsgId: \{ not: null \}/);
  assert.match(route, /sendMessage\(pageAccessToken, recipientPsid, text, replyTo\?\.externalMsgId\)/);
});

test("UI draft and timeline carry quote per conversation", () => {
  const ui = read("src/components/conversations/ChatMiddleColumn.tsx");
  const store = read("src/stores/useCrmStore.ts");
  assert.match(ui, /Trả lời trích dẫn tin này/);
  assert.match(ui, /Hủy trích dẫn/);
  assert.match(ui, /msg\.replyTo\.content/);
  assert.match(store, /replyTo\?: MessageReplySnapshot/);
  assert.match(store, /replyToMessageId: retryAttachmentsOnly \? undefined : msg\.replyTo\?\.messageId/);
});

test("sync and webhook preserve reply_to", () => {
  const meta = read("src/lib/metaFacebookClient.ts");
  const store = read("src/lib/realConversationsStore.ts");
  const webhook = read("src/app/api/webhooks/facebook/route.ts");
  const pull = read("src/lib/fbWebhookPull.ts");
  assert.match(meta, /from,reply_to,attachments/);
  assert.match(store, /extractReplyToMid\(m\.reply_to\)/);
  assert.match(webhook, /extractReplyToMid\(event\.message\?\.reply_to\)/);
  assert.match(pull, /extractReplyToMid\(raw\?\.message\?\.reply_to\)/);
});
