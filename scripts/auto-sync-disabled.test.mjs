import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("auto sync flag defaults off and only exact true enables it", () => {
  const source = read("src/lib/autoSyncConfig.ts");
  assert.match(source, /value === "true"/);
  assert.match(source, /NEXT_PUBLIC_OMNICRM_AUTO_SYNC_ENABLED/);
  assert.doesNotMatch(source, /OMNICRM_AUTO_SYNC_ENABLED\s*\|\|/);
});

test("Vercel has no scheduled sync jobs", () => {
  assert.deepEqual(JSON.parse(read("vercel.json")), { crons: [] });
});

test("poll route gates background sync but manual sync stays complete", () => {
  const route = read("src/app/api/facebook/conversations/route.ts");
  assert.match(route, /if \(AUTO_SYNC_ENABLED\) \{\s*after\(\(\) => pullWorkerMessages/);
  assert.match(route, /AUTO_SYNC_ENABLED && commentsStale/);
  assert.match(route, /AUTO_SYNC_ENABLED && reconcileStale/);
  assert.doesNotMatch(route, /runManualSync/);
  assert.match(route, /pullWorkerMessages\(\{ force: true \}\)/);
  assert.match(route, /syncManualConversationsChunk/);
  assert.match(route, /syncCommentsFromMeta\(true\)/);
  assert.match(route, /reconcileMissingAutoOrders\(\)/);
  assert.match(route, /Thiếu phase/);
  assert.match(route, /refreshSpxTrackingManual\(\)/);
  assert.match(route, /spxTracking,/);
});

test("manual SPX refresh is unthrottled, leased and non-fatal", () => {
  const source = read("src/lib/spxTrackingRefresh.ts");
  assert.match(source, /export async function refreshSpxTrackingManual/);
  assert.match(source, /acquireLease\(prisma, token\)/);
  assert.match(source, /statuses: \["WAITING_SHIPPER", "SHIPPED", "RETURNING", "PARTIAL_RETURN", "EXCHANGING", "DELIVERED", "PAID"\]/);
  assert.match(source, /spx_tracking_manual_last_attempt_at/);
  assert.doesNotMatch(
    source.slice(source.indexOf("refreshSpxTrackingManual")),
    /AUTO_MIN_INTERVAL_MS/
  );
});

test("cron sync endpoints no-op while auto sync is disabled", () => {
  for (const path of [
    "src/app/api/cron/reconcile-auto-orders/route.ts",
    "src/app/api/cron/spx-tracking-refresh/route.ts",
    "src/app/api/cron/webhook-health/route.ts",
    "src/app/api/cron/backfill-conversations/route.ts",
  ]) {
    assert.match(read(path), /if \(!AUTO_SYNC_ENABLED\)/);
    assert.match(read(path), /auto_sync_disabled/);
  }
});

test("inbox delta poll is light, SPX autofetch stays gated", () => {
  // Hop thu tu hien tin webhook da ghi vao Neon bang poll delta 10s
  // khi tab dang mo; route GET khong quet Graph/SPX khi AUTO_SYNC tat
  // (da khoa o test tren). SPX autofetch van bi khoa.
  const inbox = read("src/components/conversations/ConversationListColumn.tsx");
  assert.match(inbox, /AUTO_SYNC_ENABLED \? 5000 : 10000/);
  assert.match(inbox, /document\.hidden/);
  assert.doesNotMatch(
    inbox,
    /if \(!AUTO_SYNC_ENABLED\) return;\s*const interval = setInterval/
  );
  assert.match(read("src/app/orders/page.tsx"), /if \(!AUTO_SYNC_ENABLED\) return;/);
  assert.match(
    read("src/components/conversations/PosOrderRightColumn.tsx"),
    /if \(!AUTO_SYNC_ENABLED\) return;/
  );
});
