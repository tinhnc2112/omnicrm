import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { detectRepeatOrderIntent } from "../src/lib/repeatOrderIntent.ts";
import { zaloGroupSenderCustomerId } from "../src/lib/zaloGroupIdentity.ts";
import {
  exactThreadIdFromUrl,
  filterConflictingAssignments,
  isRealFbcdnAvatar,
  resolveBatchProfileTarget,
} from "../src/lib/facebookProfileMatch.ts";
import { activePagesOnly, pickDefaultActivePage } from "../src/lib/connectedPageSelection.ts";
import { collectAccountsPages, selectPagesToSave } from "../src/lib/exchangeTokenPages.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const at = (minute) => new Date(Date.UTC(2026, 11, 9, 6, minute));
const confirmCtx = (reply) =>
  detectRepeatOrderIntent(
    [
      { id: "m1", content: "Bột tỏi", createdAt: at(1) },
      { id: "a1", content: "Em gửi về địa chỉ cũ đúng không ạ?", createdAt: at(2), senderType: "AGENT" },
      { id: "m2", content: reply, createdAt: at(3) },
    ],
    { isReturningCustomer: true }
  );

test("'đừng' is a refusal, never a 'đúng' confirmation", () => {
  for (const reply of ["đừng", "Đừng nhé", "đừng gửi", "dung", "dùng"]) {
    assert.equal(confirmCtx(reply), null, reply);
  }
  for (const reply of ["đúng", "đúng rồi", "dung roi", "ok"]) {
    assert.ok(confirmCtx(reply), reply);
  }
  // Refusal cancels an earlier tentative product mention.
  assert.equal(
    detectRepeatOrderIntent(
      [
        { id: "m1", content: "Cho em bột tỏi 200g", createdAt: at(1) },
        { id: "m2", content: "Đừng gửi nữa nhé", createdAt: at(2) },
      ],
      { isReturningCustomer: true }
    ),
    null
  );
  // Legit repeat orders still detected.
  assert.ok(
    detectRepeatOrderIntent(
      [{ id: "m1", content: "đặt thêm 2 hũ bột hành, địa chỉ cũ", createdAt: at(1) }],
      { isReturningCustomer: true }
    )
  );
});

test("only DELIVERED lowers the returning threshold; missing phone creates nothing", () => {
  const auto = read("src/lib/autoOrderFromPhone.ts");
  assert.match(auto, /status: "DELIVERED"/);
  assert.doesNotMatch(auto, /allowMissingPhone: true/);
  assert.match(auto, /if \(!phone\) \{\s*return \{ created: false, reason: "invalid-phone" \}/);
  assert.match(auto, /representative-customer/);
  // Specified-but-disconnected channel must not fall back to another Page.
  assert.match(auto, /if \(!channelRow && requestedChannelId\)/);
});

test("zalo group data attaches to senderId, not the group representative", () => {
  assert.equal(zaloGroupSenderCustomerId("group", "u123", false), "zalo_cust_u123");
  assert.equal(zaloGroupSenderCustomerId("group", "", false), null);
  assert.equal(zaloGroupSenderCustomerId("group", "0", false), null);
  assert.equal(zaloGroupSenderCustomerId("group", "u123", true), null);
  assert.equal(zaloGroupSenderCustomerId("user", "u123", false), null);
  const store = read("src/lib/zaloStore.ts");
  assert.match(store, /zaloGroupSenderCustomerId\(/);
  assert.match(store, /customerId: orderCustomer\.id/);
  assert.match(store, /hasPhone: isGroup \? false/);
  assert.doesNotMatch(store, /const name = \(!isSelf && event\.senderName\)/);
});

test("batch profile: exact thread id, unique target, real fbcdn hostname", () => {
  assert.equal(exactThreadIdFromUrl("https://facebook.com/inbox/1234"), "1234");
  assert.equal(exactThreadIdFromUrl("https://facebook.com/inbox/1234/?x=1"), "1234");
  assert.equal(exactThreadIdFromUrl("https://facebook.com/profile/1234"), null);

  const known = new Set(["c1", "c2"]);
  const byThread = new Map([
    ["1234", new Set(["c1"])],
    ["9999", new Set(["c1", "c2"])],
  ]);
  // Thread 123 must not match /inbox/1234's customer.
  assert.equal(resolveBatchProfileTarget({ globalId: "5", threadId: "123" }, known, byThread), null);
  assert.equal(resolveBatchProfileTarget({ globalId: "5", threadId: "1234" }, known, byThread), "c1");
  // Ambiguous thread and customer/thread conflict assign nobody.
  assert.equal(resolveBatchProfileTarget({ globalId: "5", threadId: "9999" }, known, byThread), null);
  assert.equal(
    resolveBatchProfileTarget({ globalId: "5", customerId: "c2", threadId: "1234" }, known, byThread),
    null
  );
  assert.equal(
    resolveBatchProfileTarget({ globalId: "5", customerId: "missing" }, known, byThread),
    null
  );

  assert.deepEqual(
    filterConflictingAssignments([
      { customerId: "c1", globalId: "5" },
      { customerId: "c2", globalId: "5" },
      { customerId: "c3", globalId: "6" },
      { customerId: "c3", globalId: "7" },
      { customerId: "c4", globalId: "8" },
    ]),
    [{ customerId: "c4", globalId: "8" }]
  );

  assert.equal(isRealFbcdnAvatar("https://scontent.xx.fbcdn.net/v/pic.jpg"), true);
  assert.equal(isRealFbcdnAvatar("https://fbcdn.net/pic.jpg"), true);
  assert.equal(isRealFbcdnAvatar("https://fbcdn.net.evil.example/pic.jpg"), false);
  assert.equal(isRealFbcdnAvatar("https://evil.example/fbcdn.net/pic.jpg"), false);
  assert.equal(isRealFbcdnAvatar("https://notfbcdn.net/pic.jpg"), false);
  assert.equal(isRealFbcdnAvatar("http://scontent.fbcdn.net/pic.jpg"), false);
  assert.equal(
    isRealFbcdnAvatar("https://scontent.fbcdn.net/84628273_176159830277856_n.jpg"),
    false
  );
});

test("only isConnected pages are usable/default; stale pageId save cannot reactivate", () => {
  const pages = [
    { pageId: "removed", isActive: false },
    { pageId: "live", isActive: true },
  ];
  assert.deepEqual(activePagesOnly(pages).map((p) => p.pageId), ["live"]);
  assert.equal(pickDefaultActivePage(pages, "removed")?.pageId, "live");
  assert.equal(pickDefaultActivePage([{ pageId: "x", isActive: false }], "x"), undefined);
  const cfg = read("src/lib/webhookConfig.ts");
  assert.match(cfg, /where: \{ type: "FACEBOOK_PAGE", isConnected: true \}/);
  assert.match(cfg, /if \(config\.pageId && config\.pageAccessToken\)/);
});

test("exchange token saves only target/connected pages and paginates", async () => {
  const pages = [
    { pageId: "a", permanentToken: "t1" },
    { pageId: "b", permanentToken: "t2" },
    { pageId: "c", permanentToken: "" },
  ];
  const connected = new Set(["b"]);
  assert.deepEqual(
    selectPagesToSave(pages, { autoSave: true, connectedPageIds: connected }).map((p) => p.pageId),
    ["b"]
  );
  assert.deepEqual(
    selectPagesToSave(pages, { autoSave: true, selectedPageIds: ["a"], connectedPageIds: connected }).map((p) => p.pageId),
    ["a"]
  );
  assert.deepEqual(
    selectPagesToSave(pages, { autoSave: true, connectedPageIds: new Set() }),
    []
  );
  assert.deepEqual(
    selectPagesToSave([pages[0]], { autoSave: true, connectedPageIds: new Set() }).map((p) => p.pageId),
    ["a"]
  );
  assert.deepEqual(
    selectPagesToSave(pages, { autoSave: false, selectedPageIds: ["a"], connectedPageIds: connected }),
    []
  );

  const fetched = [];
  const rows = await collectAccountsPages(
    {
      data: [{ id: "1" }, { id: "2" }],
      paging: { next: "https://graph.facebook.com/v21.0/me/accounts?after=x" },
    },
    async (url) => {
      fetched.push(url);
      return { data: [{ id: "2" }, { id: "3" }] };
    }
  );
  assert.deepEqual(rows.map((r) => r.id), ["1", "2", "3"]);
  assert.equal(fetched.length, 1);
  // Never follow paging.next to a non-Graph host with the bearer token.
  const blocked = await collectAccountsPages(
    { data: [{ id: "1" }], paging: { next: "https://evil.example/accounts" } },
    async () => ({ data: [{ id: "9" }] })
  );
  assert.deepEqual(blocked.map((r) => r.id), ["1"]);
});
