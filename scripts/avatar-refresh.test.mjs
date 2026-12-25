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
  assert.match(store, /pageId, updates: toBatchAvatarUpdates/);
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
