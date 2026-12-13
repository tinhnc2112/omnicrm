import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  advanceContiguousWatermark,
  clampLimit,
  deltaCursorDecision,
  encodeLeaseValue,
  isRawConversationMerged,
  leaseIsHeld,
  missingMessageIds,
  pageConversationIdentity,
  parseLeaseValue,
  phaseOutcome,
  pickPageConversation,
  resolveProgressPage,
} from "../src/lib/syncReliabilityLogic.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("conversation lookup never matches by customerId alone", () => {
  const identity = pageConversationIdentity("pageA", "psid1");
  const rows = [
    // Same customer, other Page + a comment thread: both must be ignored.
    { id: "fb_conv_pageB_psid1", channelId: "fb_pageB", customerId: "fb_cust_psid1" },
    { id: "fb_comment_post1", channelId: "fb_pageA", customerId: "fb_cust_psid1" },
  ];
  assert.equal(pickPageConversation(rows, identity), null);
  const exact = { id: "fb_conv_pageA_psid1", channelId: "fb_pageA", customerId: "fb_cust_psid1" };
  assert.equal(pickPageConversation([...rows, exact], identity), exact);
  // Legacy row of another Page is not adopted; legacy without channel is.
  assert.equal(
    pickPageConversation(
      [{ id: "fb_conv_psid1", channelId: "fb_pageB", customerId: "fb_cust_psid1" }],
      identity
    ),
    null
  );
  const legacy = { id: "fb_conv_psid1", channelId: "fb_pageA", customerId: "fb_cust_psid1" };
  assert.equal(pickPageConversation([legacy], identity), legacy);
});

test("already-merged check is by message id, not row count", () => {
  const allowed = ["fb_conv_pageA_psid1", "fb_conv_psid1"];
  // Equal count (2 stored vs 2 raw) but one raw id missing and the
  // other stored under the wrong conversation.
  const existing = [
    { id: "m1", conversationId: "fb_conv_pageA_psid1" },
    { id: "spx_event_1", conversationId: "fb_conv_pageA_psid1" },
    { id: "m2", conversationId: "fb_conv_pageB_psid1" },
  ];
  assert.deepEqual(missingMessageIds(["m1", "m2"], existing, allowed), ["m2"]);
  assert.equal(
    isRawConversationMerged({
      rawTime: 100, dbTime: 100, rawMessageIds: ["m1", "m2"],
      existingRows: existing, allowedConversationIds: allowed,
    }),
    false
  );
  assert.equal(
    isRawConversationMerged({
      rawTime: 100, dbTime: 100, rawMessageIds: ["m1"],
      existingRows: existing, allowedConversationIds: allowed,
    }),
    true
  );
  assert.equal(
    isRawConversationMerged({
      rawTime: 100, dbTime: 99, rawMessageIds: ["m1"],
      existingRows: existing, allowedConversationIds: allowed,
    }),
    false
  );
});

test("worker watermark only advances over contiguous successes", () => {
  assert.deepEqual(
    advanceContiguousWatermark(0, [
      { createdAt: 10, ok: true },
      { createdAt: 20, ok: false },
      { createdAt: 30, ok: true },
    ]),
    { watermark: 10, failed: 1, complete: false }
  );
  // Same timestamp as the failure must not be skipped.
  assert.equal(
    advanceContiguousWatermark(0, [
      { createdAt: 10, ok: true },
      { createdAt: 20, ok: true },
      { createdAt: 20, ok: false },
    ]).watermark,
    10
  );
  assert.deepEqual(
    advanceContiguousWatermark(5, [
      { createdAt: 10, ok: true },
      { createdAt: 20, ok: true },
    ]),
    { watermark: 20, failed: 0, complete: true }
  );
  assert.equal(advanceContiguousWatermark(5, [{ createdAt: 10, ok: false }]).watermark, 5);
});

test("delta cursor stops at last returned row when truncated", () => {
  const rows = [
    { id: "a", updatedAt: new Date(1000) },
    { id: "b", updatedAt: new Date(1000) },
    { id: "c", updatedAt: new Date(1000) },
  ];
  const truncated = deltaCursorDecision(rows, 2, 9999);
  assert.equal(truncated.hasMore, true);
  assert.equal(truncated.serverTime, 1000);
  assert.equal(truncated.nextSinceId, "b");
  assert.deepEqual(truncated.page.map((r) => r.id), ["a", "b"]);
  const full = deltaCursorDecision(rows.slice(0, 2), 2, 9999);
  assert.equal(full.hasMore, false);
  // Query start, not post-query now: updates during the query re-read.
  assert.equal(full.serverTime, 9999);
  assert.equal(full.nextSinceId, "");
});

test("lease value carries owner and fencing token; legacy parses", () => {
  const value = encodeLeaseValue({ owner: "sync-1", until: 5000, fence: 3 });
  const lease = parseLeaseValue(value);
  assert.deepEqual(
    { owner: lease.owner, until: lease.until, fence: lease.fence },
    { owner: "sync-1", until: 5000, fence: 3 }
  );
  assert.equal(leaseIsHeld(lease, 4999), true);
  assert.equal(leaseIsHeld(lease, 5000), false);
  const legacy = parseLeaseValue(new Date(5000).toISOString());
  assert.equal(legacy.owner, "");
  assert.equal(legacy.until, 5000);
  assert.equal(parseLeaseValue("not-a-lease"), null);
});

test("manual progress cursor is bound to pageId, not list index", () => {
  assert.deepEqual(
    resolveProgressPage({ pageId: "pageB", pageIdx: 1, after: "cur" }, ["pageB", "pageA"]),
    { action: "reindex", pageIdx: 0 }
  );
  assert.deepEqual(
    resolveProgressPage({ pageId: "pageGone", pageIdx: 0, after: "cur" }, ["pageA"]),
    { action: "reset", pageIdx: 0 }
  );
  assert.deepEqual(
    resolveProgressPage({ pageIdx: 0, after: "cur", scannedThisPage: 25 }, ["pageA"]),
    { action: "reset", pageIdx: 0 }
  );
});

test("phase outcomes never report skipped/error/truncated as success", () => {
  assert.equal(phaseOutcome("worker", { ok: true, skipped: false, failed: 0 }).complete, true);
  assert.equal(phaseOutcome("worker", { skipped: true, error: "x" }).complete, false);
  assert.equal(phaseOutcome("worker", { failed: 2, incomplete: true }).complete, false);
  assert.equal(phaseOutcome("comments", { error: null, warnings: [], pages: [] }).complete, true);
  assert.equal(phaseOutcome("comments", { error: "boom", warnings: [] }).complete, false);
  assert.equal(phaseOutcome("comments", { warnings: ["truncated"] }).complete, false);
  assert.equal(phaseOutcome("comments", { skippedCooldown: true }).complete, false);
  assert.equal(phaseOutcome("reconcile", { scannedTruncated: true }).complete, false);
  assert.equal(phaseOutcome("reconcile", { error: "reconcile_failed" }).complete, false);
  assert.equal(phaseOutcome("spx", { ok: true, skipped: false, stale: false }).complete, true);
  assert.equal(phaseOutcome("spx", { ok: true, skipped: true, stale: false }).complete, false);
  assert.equal(phaseOutcome("spx", { ok: false, stale: true }).complete, false);
  assert.equal(phaseOutcome("spx", { ok: true, refresh: { failed: 1 } }).complete, false);
});

test("limits are clamped", () => {
  assert.equal(clampLimit("99999", 50, 100), 100);
  assert.equal(clampLimit("-5", 50, 100), 50);
  assert.equal(clampLimit("abc", 50, 100), 50);
  assert.equal(clampLimit("0", 50, 100), 50);
  assert.equal(clampLimit("7.9", 50, 100), 7);
});

test("ingest creates conversation before message and routes are honest", () => {
  const store = read("src/lib/realConversationsStore.ts");
  const incoming = store.slice(
    store.indexOf("export async function handleIncomingWebhookMessage"),
    store.indexOf("export async function appendSentFacebookMessage")
  );
  assert.ok(incoming.indexOf("ensureConversationRow") < incoming.indexOf("prisma.message.upsert"));
  assert.doesNotMatch(store, /OR: \[\{ id: pageConvId \}, \{ id: legacyConvId \}, \{ customerId \}\]/);
  assert.match(store, /advanceContiguousWatermark|isRawConversationMerged/);
  assert.match(store, /deleteMany\(\{\s*where: \{ key: SYNC_LEASE_KEY, value: lease\.value \}/);

  const pull = read("src/lib/fbWebhookPull.ts");
  assert.match(pull, /advanceContiguousWatermark\(since, outcomes\)/);
  assert.doesNotMatch(pull, /maxTs/);

  const webhook = read("src/app/api/webhooks/facebook/route.ts");
  assert.match(webhook, /recordWebhookIngestError\(failure\)/);
  assert.match(webhook, /Webhook ingest incomplete", \{ status: 500 \}/);

  const route = read("src/app/api/facebook/conversations/route.ts");
  assert.doesNotMatch(route, /runManualSync/);
  assert.match(route, /GET không đồng bộ nữa/);
  assert.match(route, /Thiếu phase/);
  assert.doesNotMatch(route, /success: true, phase, done: true/);
});

test("merge backfills message gap beyond the 25-message window", () => {
  const store = read("src/lib/realConversationsStore.ts");
  // Gap detection: full 25-message window whose oldest message is not
  // in DB yet, then page older messages until a known id is reached.
  assert.match(store, /rawMsgs\.length >= 25/);
  assert.match(store, /!existingMessageById\.has\(sortedMsgs\[0\]\.id\)/);
  assert.match(store, /getConversationMessagesPage\(/);
  assert.match(store, /knownRows\.length > 0\) break/);
  const client = read("src/lib/metaFacebookClient.ts");
  assert.match(client, /getConversationByUserId/);
  assert.match(client, /user_id: psid/);
});

test("webhook ingests standby events while Business Agent holds thread", () => {
  const webhook = read("src/app/api/webhooks/facebook/route.ts");
  assert.match(webhook, /entry\.standby/);
  assert.match(webhook, /messagingEvents/);
});
