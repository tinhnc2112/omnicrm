import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  assignCommentThreads,
  buildSubscribedFields,
  commentConversationId,
  commentCustomerId,
  classifyPagePostSource,
  commentSourceRank,
  groupFeedCommentEvents,
  pagePostBelongsToPage,
  collectPaginated,
  dedupeAdStories,
  dedupeComments,
  extractFeedCommentEvents,
  mapAdToStory,
  mergeAdsConfigRows,
  normalizeAdAccountId,
  parseAdAccountIds,
  publicAdsStatus,
  resolveStoryPageId,
  sanitizeMetaError,
  shouldIncludeAd,
  shouldSealCommentCount,
} from "../src/lib/facebookAdsLogic.js";

import {
  commentAuthorMatchesConversation,
  isPlaceholderAvatar,
  normalizeCommentAuthor,
} from "../src/lib/commentIdentityLogic.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("act_ normalization and multiple account parsing", () => {
  assert.equal(normalizeAdAccountId("act_123456789"), "123456789");
  assert.equal(normalizeAdAccountId(" 987654321 "), "987654321");
  assert.deepEqual(parseAdAccountIds("act_111111, 222222\nact_111111;333333"), [
    "111111",
    "222222",
    "333333",
  ]);
  assert.deepEqual(parseAdAccountIds(["act_444444", "555555"]), ["444444", "555555"]);
});

test("legacy + new ads config merge, public status never leaks token", () => {
  const cfg = mergeAdsConfigRows([
    { key: "fb_ads_user_token", value: "SECRET_TOKEN_VALUE_123" },
    { key: "fb_ads_account_id", value: "act_111111" },
    { key: "fb_ads_account_ids", value: JSON.stringify(["222222", "act_333333"]) },
    {
      key: "fb_ads_accounts_meta",
      value: JSON.stringify([{ id: "222222", name: "Shop Ads", accountStatus: 1 }]),
    },
    {
      key: "fb_ads_token_meta",
      value: JSON.stringify({ hasAdsRead: true, scopes: ["ads_read"] }),
    },
  ]);
  assert.deepEqual(cfg.accountIds, ["222222", "333333", "111111"]);
  const status = publicAdsStatus(cfg);
  assert.equal(status.configured, true);
  assert.equal(status.hasUserToken, true);
  assert.equal(JSON.stringify(status).includes("SECRET_TOKEN_VALUE_123"), false);
  assert.equal(status.accounts.find((a) => a.id === "222222").name, "Shop Ads");
});

test("missing optional ads_read config does not warn or block Page flow", () => {
  const empty = publicAdsStatus(mergeAdsConfigRows([]));
  assert.equal(empty.state, "not_configured");
  assert.equal(empty.warning, "");
  assert.equal(empty.optional, true);
  assert.equal(empty.pageFirst, true);
  const noScope = mergeAdsConfigRows([
    { key: "fb_ads_user_token", value: "tok" },
    { key: "fb_ads_account_ids", value: '["111111"]' },
    { key: "fb_ads_token_meta", value: '{"hasAdsRead":false}' },
  ]);
  assert.equal(publicAdsStatus(noScope).state, "missing_ads_read");
  assert.equal(publicAdsStatus(noScope).warning, "");
});

test("ads pagination follows cursors and flags truncation", async () => {
  const pages = {
    undefined: { data: [{ id: "1" }, { id: "2" }], paging: { cursors: { after: "c1" } } },
    c1: { data: [{ id: "3" }], paging: { cursors: { after: "c2" } } },
    c2: { data: [{ id: "4" }] },
  };
  const full = await collectPaginated(async (after) => pages[String(after)], {
    maxItems: 100,
  });
  assert.deepEqual(full.items.map((x) => x.id), ["1", "2", "3", "4"]);
  assert.equal(full.truncated, false);
  const capped = await collectPaginated(async (after) => pages[String(after)], {
    maxItems: 2,
  });
  assert.equal(capped.truncated, true);
});

test("recently paused ads included, old paused/archived excluded", () => {
  const now = Date.parse("2026-12-09T00:00:00Z");
  assert.equal(shouldIncludeAd({ effective_status: "ACTIVE" }, now), true);
  assert.equal(
    shouldIncludeAd(
      { effective_status: "PAUSED", updated_time: "2026-12-08T00:00:00Z" },
      now
    ),
    true
  );
  assert.equal(
    shouldIncludeAd(
      { effective_status: "CAMPAIGN_PAUSED", updated_time: "2026-10-01T00:00:00Z" },
      now
    ),
    false
  );
  assert.equal(shouldIncludeAd({ effective_status: "ARCHIVED" }, now), false);
});

test("story maps to correct Page; conflicts and foreign pages rejected", () => {
  const known = ["111", "222"];
  const story = mapAdToStory(
    {
      id: "ad1",
      name: "Ad A",
      effective_status: "ACTIVE",
      campaign: { id: "c1", name: "Camp" },
      creative: {
        effective_object_story_id: "222_999",
        object_story_spec: { page_id: "222" },
      },
    },
    "act_555555"
  );
  assert.equal(story.accountId, "555555");
  assert.equal(resolveStoryPageId(story, { id: "222_999", from: { id: "222" } }, known), "222");
  assert.equal(
    resolveStoryPageId(story, { id: "222_999", from: { id: "111" } }, known),
    null
  );
  assert.equal(
    resolveStoryPageId({ storyId: "999_1", pageIdFromSpec: "999" }, { from: { id: "999" } }, known),
    null
  );
});

test("many ads sharing one post dedupe into one story with all names", () => {
  const stories = dedupeAdStories([
    { storyId: "111_1", adId: "a1", adName: "Ad 1", campaignName: "C1", accountId: "10" },
    { storyId: "111_1", adId: "a2", adName: "Ad 2", campaignName: "C1", accountId: "20" },
    { storyId: "111_2", adId: "a3", adName: "Ad 3", campaignName: "C2", accountId: "10" },
  ]);
  assert.equal(stories.length, 2);
  assert.deepEqual(stories[0].adNames, ["Ad 1", "Ad 2"]);
  assert.deepEqual(stories[0].accountIds, ["10", "20"]);
});

test("replies dedupe by comment id (phone reply processed once)", () => {
  const reply = {
    id: "c2",
    parent: { id: "c1" },
    message: "SĐT 0901234567",
    created_time: "2026-12-09T01:00:00Z",
  };
  const deduped = dedupeComments([{ id: "c1", message: "giá?" }, reply, { ...reply }]);
  assert.equal(deduped.length, 2);
  const store = read("src/lib/realConversationsStore.ts");
  assert.match(store, /dedupeComments\(commentsInput\)/);
  assert.match(store, /hookPhoneOrder\(page, conversationId, msgId, phones\[0\], createdAt, \{/);
  // Auto-order itself dedupes by phone/open order.
  assert.match(read("src/lib/autoOrderFromPhone.ts"), /has-open-order/);
});

test("truncated/errored comment fetch never seals total_count", () => {
  assert.equal(shouldSealCommentCount({ truncated: true, fetched: 500, total: 900 }), false);
  assert.equal(
    shouldSealCommentCount({ truncated: false, error: "x", fetched: 0, total: 9 }),
    false
  );
  assert.equal(shouldSealCommentCount({ truncated: false, fetched: 9, total: 9 }), true);
  const client = read("src/lib/metaFacebookClient.ts");
  assert.match(client, /filter: "stream"/);
  assert.match(client, /getAllPostCommentsDetailed/);
  assert.match(client, /collectPaginated/);
});

test("subscribed fields keep Messenger fields and add feed", () => {
  const fields = buildSubscribedFields(["messages", "message_reads", "custom_field"]);
  for (const required of [
    "messages",
    "messaging_postbacks",
    "message_reads",
    "message_echoes",
    "feed",
    "custom_field",
  ]) {
    assert.ok(fields.includes(required), required);
  }
});

test("feed webhook events extracted for direct ingest", () => {
  const events = extractFeedCommentEvents({
    id: "111",
    changes: [
      {
        field: "feed",
        value: {
          item: "comment",
          comment_id: "111_1_2",
          post_id: "111_1",
          verb: "add",
          from: { id: "999", name: "Khách" },
          created_time: 1765000000,
        },
      },
      { field: "feed", value: { item: "like", comment_id: "x" } },
    ],
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].commentId, "111_1_2");
  const webhook = read("src/app/api/webhooks/facebook/route.ts");
  assert.match(webhook, /ingestFeedCommentEvents/);
  assert.doesNotMatch(webhook, /syncCommentsFromMeta/);
  assert.match(read("src/lib/fbWebhookPull.ts"), /ingestFeedCommentEvents/);
});

test("exchange-token saves ads user token/accounts without leaking it", () => {
  const route = read("src/app/api/facebook/exchange-token/route.ts");
  assert.match(route, /saveAdsUserToken\(\{/);
  assert.match(route, /source: "exchange-token"/);
  assert.match(route, /subscribePageToWebhookDetailed/);
  assert.doesNotMatch(route, /longLivedUserToken:\s*longLivedUserToken/);
  assert.doesNotMatch(route, /access_token=\$\{longLivedUserToken\}/);
  const config = read("src/lib/facebookAdsConfig.ts");
  assert.match(config, /me\/adaccounts/);
  assert.match(config, /ads_read/);
  assert.match(config, /fb_ads_account_ids/);
});

test("Page-first classification, ownership and feed grouping", () => {
  assert.equal(classifyPagePostSource({ is_published: true }, "ads_posts"), "ad_comment");
  assert.equal(classifyPagePostSource({ is_published: false }, "feed"), "dark_post_comment");
  assert.equal(classifyPagePostSource({ is_published: true }, "feed"), "comment");
  assert.ok(commentSourceRank("ad_comment") > commentSourceRank("dark_post_comment"));
  assert.equal(pagePostBelongsToPage({ id: "111_1", from: { id: "111" } }, "111"), true);
  assert.equal(pagePostBelongsToPage({ id: "999_1", from: { id: "999" } }, "111"), false);
  assert.equal(pagePostBelongsToPage({ id: "111_1" }, "111"), true);
  const groups = groupFeedCommentEvents([
    { pageId: "111", postId: "111_1", commentId: "c1", verb: "add" },
    { pageId: "111", postId: "111_1", commentId: "c1", verb: "add" },
    { pageId: "111", postId: "111_1", commentId: "c2", verb: "add" },
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].events.length, 2);
});

test("manual sync is Page-first; ads optional; auto sync stays off", () => {
  const route = read("src/app/api/facebook/conversations/route.ts");
  assert.match(route, /newAdComments: commentSync\.newAdComments/);
  assert.match(route, /ads: commentSync\.ads/);
  assert.match(route, /commentWarnings: commentSync\.warnings/);
  const store = read("src/lib/realConversationsStore.ts");
  assert.match(store, /getPageCommentDiscovery/);
  assert.match(store, /ingestFeedCommentEvents\(pendingEvents\)/);
  assert.doesNotMatch(store, /warnings\.push\(adsSummary\.warning\)/);
  assert.match(store, /getAdsForAccount\(accountId, adsConfig\.userToken\)/);
  assert.match(store, /dedupeAdStories\(allStories\)/);
  assert.equal(JSON.parse(read("vercel.json")).crons.length, 0);
  assert.match(read("src/lib/autoSyncConfig.ts"), /value === "true"/);
});

test("error sanitizer strips tokens", () => {
  const cleaned = sanitizeMetaError(
    "fail access_token=EAAsecretsecretsecret Bearer EAAsecretsecretsecret",
    []
  );
  assert.equal(cleaned.includes("EAAsecret"), false);
});

test("settings hides ads_read block and shows canonical Worker callback", () => {
  const settings = read("src/app/settings/page.tsx");
  assert.doesNotMatch(settings, /Quảng cáo Facebook \(bình luận quảng cáo\)/);
  assert.match(settings, /canonicalFacebookWebhookUrl/);
  assert.match(settings, /Đăng ký nhận bình luận \(feed\)/);
  const urlHelper = read("src/lib/facebookWebhookUrl.ts");
  assert.match(urlHelper, /giavikinhmon-fb-webhook\.tinhnc1\.workers\.dev/);
  assert.match(urlHelper, /isStaleBackendWebhookUrl/);
});


test("comments split by customer, never grouped by post", () => {
  const assigned = assignCommentThreads([
    { id: "c1", from: { id: "u1", name: "A" }, message: "giá" },
    { id: "c2", from: { id: "u2", name: "B" }, message: "xin giá" },
    { id: "c3", from: { id: "u1", name: "A" }, message: "thêm" },
    { id: "r1", parent: { id: "c1" }, from: { id: "111" }, message: "dạ" },
    { id: "c4", message: "unknown one" },
    { id: "c5", message: "unknown two" },
    { id: "r2", parent: { id: "c4" }, _knownSenderType: "AGENT", message: "reply" },
  ], "111");
  const key = Object.fromEntries(assigned.map((c) => [c.id, c._threadKey]));
  assert.equal(key.c1, "user:u1");
  assert.equal(key.c3, "user:u1");
  assert.equal(key.r1, "user:u1");
  assert.equal(key.c2, "user:u2");
  assert.notEqual(key.c4, key.c5);
  assert.equal(key.r2, key.c4);
  assert.notEqual(
    commentConversationId("111", "111_9", key.c1),
    commentConversationId("111", "111_9", key.c2)
  );
  assert.equal(commentCustomerId("111", key.c1), "fb_commenter_111_u1");
  const store = read("src/lib/realConversationsStore.ts");
  assert.doesNotMatch(store, /const customerId = `fb_post_\$\{postId\}`/);
  assert.match(store, /assignCommentThreads\(allComments, page\.pageId\)/);
});

test("comment reply API validates thread and supports public/private", () => {
  const route = read("src/app/api/facebook/comments/reply/route.ts");
  assert.match(route, /senderType: "CUSTOMER"/);
  assert.match(route, /privateReplyToComment/);
  assert.match(route, /replyToComment\(target\.id/);
  assert.match(route, /PRIVATE_REPLY_EXPIRED/);
  const client = read("src/lib/metaFacebookClient.ts");
  assert.match(client, /recipient: \{ comment_id: commentId \}/);
  const chat = read("src/components/conversations/ChatMiddleColumn.tsx");
  assert.match(chat, /Trả lời công khai/);
  assert.match(chat, /Nhắn riêng/);
});

test("comment identity backfill keeps name and real avatar, rejects mismatches", () => {
  const author = normalizeCommentAuthor({
    commentId: "122_456",
    authorId: "100012345678",
    name: "Nguyễn Văn A",
    avatarUrl: "https://scontent.xx.fbcdn.net/avatar.jpg",
    pageId: "111",
    postId: "111_122",
  });
  assert.equal(author.name, "Nguyễn Văn A");
  assert.match(author.avatarUrl, /fbcdn/);
  assert.equal(isPlaceholderAvatar("https://ui-avatars.com/api/?name=Khach"), true);
  const conversation = { id: "fb_comment_x", adOrPostId: "111_122", channel: { externalId: "111" } };
  assert.equal(commentAuthorMatchesConversation(author, conversation, { id: "122_456", senderType: "CUSTOMER" }), true);
  assert.equal(commentAuthorMatchesConversation(author, { ...conversation, adOrPostId: "111_999" }, { id: "122_456", senderType: "CUSTOMER" }), false);
  assert.equal(normalizeCommentAuthor({ ...author, name: "Khách bình luận" }), null);
  const bridge = read("src/lib/extensionBridge.ts");
  assert.match(bridge, /CRAWL_COMMENT_AUTHORS/);
  const settings = read("src/components/settings/FacebookOAuthConnect.tsx");
  // Anh chot 29/12/2026: khong bay nut quet/dong bo binh luan trong
  // Cai dat; ten/avatar chay tu dong nen, giao dien chi giu Ket noi.
  assert.doesNotMatch(settings, /Quét tên & avatar bình luận|Đồng bộ bình luận quảng cáo|Bình luận quảng cáo/);
  assert.match(settings, /Kết nối Facebook/);
  const route = read("src/app/api/facebook/comments/identity/route.ts");
  assert.match(route, /customerPatch\.avatar/);
  assert.match(route, /senderName: author\.name/);
});

test("comment retention deletes only comment threads older than 7 days", () => {
  const retention = read("src/lib/commentRetention.ts");
  assert.match(retention, /COMMENT_RETENTION_DAYS = 7/);
  assert.match(retention, /sourceKind: \{ in: COMMENT_SOURCE_KINDS \}/);
  assert.match(retention, /lastMessageAt: \{ lt: cutoff \}/);
  assert.doesNotMatch(retention, /customer\.delete|order\.delete/);
  const store = read("src/lib/realConversationsStore.ts");
  assert.match(store, /latestCustomerMs < Date\.now\(\) - 7 \* 24 \* 60 \* 60 \* 1000/);
});
