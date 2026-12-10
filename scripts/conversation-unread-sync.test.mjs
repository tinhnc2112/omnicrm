import assert from "node:assert/strict";
import test from "node:test";
import { nextUnreadCount } from "../src/lib/conversationUnreadLogic.js";

const T = (iso) => new Date(iso);

test("read in app, then sync with no new customer message stays read", () => {
  // Graph still reports unread_count > 0 because reading in OmniCRM does
  // not mark the thread read on Facebook; that value is never passed in.
  assert.equal(
    nextUnreadCount({
      existingUnreadCount: 0,
      staffReadAt: T("2026-12-10T06:00:00Z"),
      previousLastMessageAt: T("2026-12-10T06:00:00Z"),
      insertedCustomerMessageTimes: [],
    }),
    0
  );
});

test("sync backfilling old customer messages does not resurrect unread", () => {
  assert.equal(
    nextUnreadCount({
      existingUnreadCount: 0,
      staffReadAt: T("2026-12-10T06:00:00Z"),
      previousLastMessageAt: T("2026-12-10T06:00:00Z"),
      insertedCustomerMessageTimes: [
        T("2026-12-09T06:00:00Z"),
        T("2026-12-10T05:59:00Z"),
        T("2026-12-10T06:00:00Z"),
      ],
    }),
    0
  );
});

test("new customer messages after the staff read mark count exactly", () => {
  assert.equal(
    nextUnreadCount({
      existingUnreadCount: 0,
      staffReadAt: T("2026-12-10T06:00:00Z"),
      previousLastMessageAt: T("2026-12-10T06:05:00Z"),
      insertedCustomerMessageTimes: [
        T("2026-12-10T06:01:00Z"),
        T("2026-12-10T06:06:00Z"),
        T("2026-12-10T06:07:00Z"),
      ],
    }),
    3
  );
});

test("existing unread is preserved and only new customer messages add", () => {
  assert.equal(
    nextUnreadCount({
      existingUnreadCount: 2,
      staffReadAt: null,
      previousLastMessageAt: T("2026-12-10T06:00:00Z"),
      insertedCustomerMessageTimes: [
        T("2026-12-10T05:00:00Z"),
        T("2026-12-10T06:01:00Z"),
      ],
    }),
    3
  );
});

test("legacy read conversation without staffReadAt stays read on sync", () => {
  assert.equal(
    nextUnreadCount({
      existingUnreadCount: 0,
      staffReadAt: null,
      previousLastMessageAt: T("2026-12-10T06:00:00Z"),
      insertedCustomerMessageTimes: [T("2026-12-10T05:30:00Z")],
    }),
    0
  );
});

test("page echo / agent messages never add unread (not passed as customer)", () => {
  assert.equal(
    nextUnreadCount({
      existingUnreadCount: 0,
      staffReadAt: T("2026-12-10T06:00:00Z"),
      previousLastMessageAt: T("2026-12-10T06:00:00Z"),
      insertedCustomerMessageTimes: [],
    }),
    0
  );
});
