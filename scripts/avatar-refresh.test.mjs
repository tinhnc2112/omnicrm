import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  fbcdnAvatarExpiryMs,
  isRealFbcdnAvatar,
} from "../src/lib/facebookProfileMatch.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const now = Date.UTC(2026, 11, 25, 5, 40, 0);
const oe = (ms) => Math.floor(ms / 1000).toString(16);
const url = (expiryMs) =>
  `https://scontent.xx.fbcdn.net/v/pic.jpg?oe=${oe(expiryMs)}`;

test("expired fbcdn avatar is not real and can be overwritten", () => {
  assert.equal(fbcdnAvatarExpiryMs(url(now - 1000)), Math.floor((now - 1000) / 1000) * 1000);
  assert.equal(isRealFbcdnAvatar(url(now - 1000), now), false);
  assert.equal(isRealFbcdnAvatar(url(now + 60 * 60 * 1000), now), false);
  assert.equal(isRealFbcdnAvatar(url(now + 7 * 24 * 60 * 60 * 1000), now), true);
  assert.equal(isRealFbcdnAvatar("https://scontent.xx.fbcdn.net/v/pic.jpg", now), true);
});

test("avatar refresh is not gated by auto-sync", () => {
  const store = read("src/stores/useCrmStore.ts");
  assert.match(store, /if \(convs\.length > 0\) void resolveAvatarsForFreshConversations/);
  assert.doesNotMatch(store, /AUTO_SYNC_ENABLED \|\| options\?\.manualSync\) && convs\.length/);
  assert.match(store, /ensureHelperExtensionActive/);
  assert.match(store, /__avatarTopScanAt/);
  assert.match(store, /updates: toBatchAvatarUpdates\(batchThreads\)/);
});

test("new webhook customers can be matched by Graph thread map", () => {
  const route = read("src/app/api/facebook/batch-save-profiles/route.ts");
  assert.match(route, /getConversationThreadMap/);
  assert.match(route, /fb_cust_\$\{row\.psid\}/);
  assert.match(route, /threadUrlByCustomer/);
  const client = read("src/lib/metaFacebookClient.ts");
  assert.match(client, /fields: "id,link,participants\{id,name\}"/);
});

test("customer avatar falls back to colored initials, not graph silhouette", () => {
  const avatar = read("src/components/conversations/CustomerAvatar.tsx");
  assert.match(avatar, /isRealFbcdnAvatarUrl\(avatar\)/);
  assert.doesNotMatch(avatar, /avatar\.includes\("graph\.facebook\.com"\)/);
  assert.match(avatar, /bg-gradient-to-br \$\{initialsGradient\}/);
});

test("Graph merge preserves decoded profile and thread link", () => {
  const store = read("src/lib/realConversationsStore.ts");
  assert.match(store, /hasDirectProfile/);
  assert.match(store, /if \(fbThreadUrl && customer\.fbThreadUrl !== fbThreadUrl\)/);
  assert.doesNotMatch(store, /patch\.fbThreadUrl = fbThreadUrl \|\| null/);
});

test("inbox list shows avatar on load, not only after click", () => {
  const store = read("src/stores/useCrmStore.ts");
  // Quet danh sach co thu lai khi Extension nap cham, khong thu 1 lan roi bo.
  assert.match(store, /scanTopConversationAvatars/);
  assert.match(store, /attempt < 6/);
  assert.match(store, /__avatarTopScanFailAt/);
  // Poll/SSE nen cung kich hoat quet khi danh sach thieu anh that.
  assert.match(store, /missingTopAvatar/);
  assert.match(store, /!options\?\.isBackgroundPoll \|\| missingTopAvatar/);
  // Server tra avatar theo customerId, client ap thang vao danh sach.
  assert.match(store, /applyResolvedAvatars/);
  assert.match(store, /data\?\.resolvedAvatars/);
  const route = read("src/app/api/facebook/batch-save-profiles/route.ts");
  assert.match(route, /resolvedAvatars/);
  // Du lieu khach vua tai thang avatar cu/het han tren hoi thoai.
  assert.match(store, /bestCustomerAvatar\(/);
  // Avatar danh sach tai ngay, khong lazy cho click/cuon.
  const avatar = read("src/components/conversations/CustomerAvatar.tsx");
  assert.match(avatar, /loading="eager"/);
});

test("missing top Messenger avatars retry quickly and outrank comment identity", () => {
  const store = read("src/stores/useCrmStore.ts");
  assert.match(store, /missingTopMessengerAvatar/);
  assert.match(store, /hasMissingTop && now - Number\(g\.__avatarTopScanAt \|\| 0\) < 60 \* 1000/);
  assert.match(store, /if \(missingTopMessengerAvatar\(useCrmStore\.getState\(\)\.conversations\)\)/);
  assert.match(store, /isTopMessenger/);
  assert.match(store, /cooldown\.get\(c\.id\) \|\| 0\) > 2 \* 60 \* 1000/);
  assert.match(store, /__avatarTopScanInFlight \|\| g\.__avatarFreshInFlight \|\| missingTopMessengerAvatar/);
  assert.match(store, /data\.groups\.slice\(0, 1\)/);
  assert.match(store, /timeoutMs: 60000/);
});
