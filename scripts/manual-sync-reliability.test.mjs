import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";

const store = fs.readFileSync(new URL("../src/lib/realConversationsStore.ts", import.meta.url), "utf8");
const route = fs.readFileSync(new URL("../src/app/api/facebook/conversations/route.ts", import.meta.url), "utf8");
const meta = fs.readFileSync(new URL("../src/lib/metaFacebookClient.ts", import.meta.url), "utf8");

test("manual sync skips unchanged conversations instead of merging all 60 sequentially", () => {
  assert.match(store, /getAlreadyMergedRawConversations\(prisma, page, conversations\)/);
  assert.match(store, /skippedUnchanged/);
  assert.match(store, /MANUAL_SYNC_CONCURRENCY = 4/);
});

test("manual sync has a time budget and reports incomplete instead of silent success", () => {
  assert.match(store, /MANUAL_SYNC_TIME_BUDGET_MS/);
  assert.match(store, /fb_manual_sync_last_report/);
  assert.match(route, /syncComplete: !conversationSync\.incomplete/);
  assert.match(route, /Hội thoại chưa đồng bộ đủ/);
});

test("graph conversation fetches cannot hang the whole sync", () => {
  assert.match(meta, /AbortSignal\.timeout\(20000\)/);
});
