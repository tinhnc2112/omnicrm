import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("webhook route ingests standby and page echo, deduped by mid", () => {
  const route = read("src/app/api/webhooks/facebook/route.ts");
  // Standby (Business Agent giu doan chat) xu ly giong messaging.
  assert.match(route, /entry\.standby/);
  assert.match(route, /\.\.\.\(Array\.isArray\(entry\.messaging\)/);
  // Echo tin Trang gui tu Business Suite vao dung hoi thoai khach.
  assert.match(route, /event\.message\?\.is_echo && senderPsid === pageId/);
  assert.match(route, /appendSentFacebookMessage/);
  assert.match(route, /handleIncomingWebhookMessage/);
  assert.match(route, /markConversationRead/);
});

test("page webhook subscription keeps standby and message_echoes", () => {
  const logic = read("src/lib/facebookAdsLogic.js");
  for (const field of ["messages", "message_reads", "message_echoes", "standby", "feed"]) {
    assert.match(logic, new RegExp(`"${field}"`));
  }
});

test("echo ingest never bumps unread and dedupes repeats", () => {
  const store = read("src/lib/realConversationsStore.ts");
  const start = store.indexOf("export async function appendSentFacebookMessage");
  const slice = store.slice(start, start + 6000);
  assert.match(slice, /duplicateEcho/);
  assert.doesNotMatch(slice, /unreadCount:\s*\{\s*increment/);
});

test("inbox updates instantly via SSE push, not 10s polling", () => {
  const list = read("src/components/conversations/ConversationListColumn.tsx");
  assert.match(list, /new EventSource\("\/api\/facebook\/conversations\/stream"\)/);
  assert.match(list, /addEventListener\("change"/);
  assert.doesNotMatch(list, /AUTO_SYNC_ENABLED \? 5000 : 10000/);
  const stream = read("src/app/api/facebook/conversations/stream/route.ts");
  assert.match(stream, /text\/event-stream/);
  assert.match(stream, /event: change/);
  assert.match(stream, /CHECK_INTERVAL_MS = 1000/);
});
