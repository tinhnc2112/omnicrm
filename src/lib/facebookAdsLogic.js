// Pure helpers for Facebook Ads comment sync. Kept in plain JS so the
// node:test suite can import the exact production logic without a TS loader.

export const REQUIRED_PAGE_WEBHOOK_FIELDS = [
  "messages",
  "messaging_postbacks",
  "message_reads",
  "message_echoes",
  "standby",
  "feed",
];

export const AD_RECENT_PAUSED_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

const ACTIVE_LIKE_STATUSES = new Set([
  "ACTIVE",
  "IN_PROCESS",
  "WITH_ISSUES",
  "PENDING_REVIEW",
  "PREAPPROVED",
]);
const PAUSED_STATUSES = new Set(["PAUSED", "CAMPAIGN_PAUSED", "ADSET_PAUSED"]);

/** Normalize "act_123", "123" or a pasted account URL fragment to "123". */
export function normalizeAdAccountId(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const withoutPrefix = raw.replace(/^act_/i, "");
  const match = withoutPrefix.match(/\d{5,}/);
  return match ? match[0] : "";
}

/** Parse IDs from a string (comma/space/newline separated) or an array. */
export function parseAdAccountIds(input) {
  const values = Array.isArray(input)
    ? input
    : String(input ?? "").split(/[\s,;]+/);
  const out = [];
  const seen = new Set();
  for (const value of values) {
    const id = normalizeAdAccountId(value);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export function parseJsonSafe(value, fallback) {
  if (value === null || value === undefined || value === "") return fallback;
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

/**
 * Merge new + legacy AppConfig values into one ads config shape.
 * Legacy keys: fb_ads_account_id (single) + fb_ads_user_token.
 * New keys: fb_ads_account_ids (JSON array), fb_ads_accounts_meta,
 * fb_ads_token_meta. The token is returned only for server-side use;
 * callers must pass the result through publicAdsStatus() for any API/UI.
 */
export function mergeAdsConfigRows(rows) {
  const map = {};
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (row && row.key) map[row.key] = row.value;
    }
  } else if (rows && typeof rows === "object") {
    Object.assign(map, rows);
  }
  const accountIds = parseAdAccountIds([
    ...parseAdAccountIds(parseJsonSafe(map.fb_ads_account_ids, [])),
    ...parseAdAccountIds(map.fb_ads_account_id || ""),
  ]);
  const accountsMetaRaw = parseJsonSafe(map.fb_ads_accounts_meta, []);
  const accounts = (Array.isArray(accountsMetaRaw) ? accountsMetaRaw : [])
    .map((a) => ({
      id: normalizeAdAccountId(a?.id || a?.account_id),
      name: String(a?.name || ""),
      accountStatus:
        a?.accountStatus ?? a?.account_status ?? null,
      currency: a?.currency ? String(a.currency) : undefined,
      timezoneName: a?.timezoneName || a?.timezone_name || undefined,
    }))
    .filter((a) => a.id);
  for (const id of accountIds) {
    if (!accounts.some((a) => a.id === id)) {
      accounts.push({ id, name: "", accountStatus: null });
    }
  }
  const tokenMeta = parseJsonSafe(map.fb_ads_token_meta, {}) || {};
  return {
    userToken: String(map.fb_ads_user_token || ""),
    accountIds,
    accounts,
    tokenMeta: {
      hasAdsRead:
        typeof tokenMeta.hasAdsRead === "boolean" ? tokenMeta.hasAdsRead : null,
      scopes: Array.isArray(tokenMeta.scopes) ? tokenMeta.scopes.map(String) : [],
      expiresAt: tokenMeta.expiresAt || null,
      dataAccessExpiresAt: tokenMeta.dataAccessExpiresAt || null,
      updatedAt: tokenMeta.updatedAt || null,
      lastCheckedAt: tokenMeta.lastCheckedAt || null,
      lastError: tokenMeta.lastError ? sanitizeMetaError(tokenMeta.lastError) : "",
      source: tokenMeta.source || null,
    },
    lastSync: parseJsonSafe(map.fb_ads_last_sync_status, null),
  };
}

/** Safe status for API/UI: never includes the token value. */
export function publicAdsStatus(config) {
  const cfg = config || {};
  const hasToken = Boolean(cfg.userToken);
  const accountIds = cfg.accountIds || [];
  const configured = hasToken && accountIds.length > 0;
  let state = "ready";
  // ads_read is only an optional enrichment path. Page-token discovery
  // and the feed webhook are the primary route, including ads run by
  // another ad account on the Page, so missing ads config is not a
  // warning and must never make manual sync look blocked.
  let warning = "";
  if (!hasToken && accountIds.length === 0) {
    state = "not_configured";
  } else if (!hasToken) {
    state = "missing_token";
  } else if (accountIds.length === 0) {
    state = "missing_account";
  } else if (cfg.tokenMeta?.hasAdsRead === false) {
    state = "missing_ads_read";
  } else if (cfg.tokenMeta?.lastError) {
    state = "error";
  }
  return {
    configured,
    optional: true,
    pageFirst: true,
    state,
    warning,
    hasUserToken: hasToken,
    hasAdsRead: cfg.tokenMeta?.hasAdsRead ?? null,
    scopes: cfg.tokenMeta?.scopes || [],
    expiresAt: cfg.tokenMeta?.expiresAt || null,
    dataAccessExpiresAt: cfg.tokenMeta?.dataAccessExpiresAt || null,
    updatedAt: cfg.tokenMeta?.updatedAt || null,
    lastCheckedAt: cfg.tokenMeta?.lastCheckedAt || null,
    lastError: cfg.tokenMeta?.lastError
      ? sanitizeMetaError(cfg.tokenMeta.lastError)
      : "",
    source: cfg.tokenMeta?.source || null,
    accountIds,
    accounts: (cfg.accounts || []).map((a) => ({
      id: a.id,
      name: a.name || "",
      accountStatus: a.accountStatus ?? null,
      currency: a.currency,
      timezoneName: a.timezoneName,
    })),
    lastSync: cfg.lastSync || null,
  };
}

/** Strip anything that looks like a token/secret from an error message. */
export function sanitizeMetaError(error, secrets = []) {
  let text = String(error?.message || error || "").slice(0, 500);
  for (const secret of secrets) {
    if (secret && String(secret).length >= 8) {
      text = text.split(String(secret)).join("[redacted]");
    }
  }
  text = text
    .replace(/access_token=[^&\s"']+/gi, "access_token=[redacted]")
    .replace(/input_token=[^&\s"']+/gi, "input_token=[redacted]")
    .replace(/client_secret=[^&\s"']+/gi, "client_secret=[redacted]")
    .replace(/fb_exchange_token=[^&\s"']+/gi, "fb_exchange_token=[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._\-+/=]{12,}/g, "Bearer [redacted]")
    .replace(/\bEAA[A-Za-z0-9._\-]{20,}\b/g, "[redacted]");
  return text.trim();
}

/** Account statuses that can still serve ads/comments (1=active). */
export function isUsableAdAccount(account) {
  const status = account?.accountStatus ?? account?.account_status;
  if (status === null || status === undefined || status === "") return true;
  // 2 disabled, 100 pending closure, 101 closed are not usable.
  return ![2, 100, 101].includes(Number(status));
}

/**
 * Include ACTIVE ads always; include recently-paused ads (updated within
 * 30 days) so a late comment on a just-stopped ad is not lost, without
 * scanning the whole history forever.
 */
export function shouldIncludeAd(ad, now = Date.now()) {
  const status = String(ad?.effective_status || ad?.status || "").toUpperCase();
  if (ACTIVE_LIKE_STATUSES.has(status)) return true;
  if (!PAUSED_STATUSES.has(status)) return false;
  const updated = ad?.updated_time ? new Date(ad.updated_time).getTime() : NaN;
  if (Number.isNaN(updated)) return false;
  return now - updated <= AD_RECENT_PAUSED_WINDOW_MS;
}

/** Extract the story/post reference from one ad object. */
export function mapAdToStory(ad, accountId = "") {
  const creative = ad?.creative || {};
  const storyId = String(
    creative.effective_object_story_id || creative.object_story_id || ""
  ).trim();
  if (!storyId) return null;
  return {
    storyId,
    adId: String(ad.id || ""),
    adName: String(ad.name || ""),
    effectiveStatus: String(ad.effective_status || ""),
    updatedTime: ad.updated_time || null,
    accountId: normalizeAdAccountId(accountId),
    campaignId: String(ad.campaign?.id || ""),
    campaignName: String(ad.campaign?.name || ""),
    adsetId: String(ad.adset?.id || ""),
    adsetName: String(ad.adset?.name || ""),
    pageIdFromSpec: String(creative.object_story_spec?.page_id || ""),
  };
}

/** Dedupe stories globally; many ads sharing one post merge into one entry. */
export function dedupeAdStories(stories) {
  const byStory = new Map();
  for (const story of stories || []) {
    if (!story?.storyId) continue;
    const existing = byStory.get(story.storyId);
    if (!existing) {
      byStory.set(story.storyId, {
        ...story,
        adIds: story.adId ? [story.adId] : [],
        adNames: story.adName ? [story.adName] : [],
        campaignNames: story.campaignName ? [story.campaignName] : [],
        accountIds: story.accountId ? [story.accountId] : [],
      });
      continue;
    }
    const pushUnique = (arr, value) => {
      if (value && !arr.includes(value)) arr.push(value);
    };
    pushUnique(existing.adIds, story.adId);
    pushUnique(existing.adNames, story.adName);
    pushUnique(existing.campaignNames, story.campaignName);
    pushUnique(existing.accountIds, story.accountId);
    if (!existing.pageIdFromSpec && story.pageIdFromSpec) {
      existing.pageIdFromSpec = story.pageIdFromSpec;
    }
    if (!existing.campaignName && story.campaignName) {
      existing.campaignName = story.campaignName;
    }
  }
  return [...byStory.values()];
}

/**
 * Resolve which connected Page a story belongs to. Signals, in order:
 * creative object_story_spec.page_id, story id prefix "<pageId>_<postId>",
 * and the fetched post's from.id. A conflicting known Page means the
 * story must not be assigned to either channel.
 */
export function resolveStoryPageId(story, post, knownPageIds) {
  const known = new Set((knownPageIds || []).map(String));
  const signals = [];
  if (story?.pageIdFromSpec) signals.push(String(story.pageIdFromSpec));
  const prefix = String(story?.storyId || post?.id || "").split("_")[0];
  if (prefix && /^\d+$/.test(prefix)) signals.push(prefix);
  if (post?.from?.id) signals.push(String(post.from.id));
  const knownSignals = [...new Set(signals.filter((id) => known.has(id)))];
  if (knownSignals.length === 1) return knownSignals[0];
  return null;
}

/**
 * Whether a comment fetch may seal the stored total_count. Truncated or
 * errored fetches must never seal, otherwise unseen comments are skipped
 * forever on later syncs.
 */
/** @param {{ truncated?: boolean, error?: string, fetched?: number, total?: number }} input */
export function shouldSealCommentCount({ truncated, error, fetched, total }) {
  if (error || truncated) return false;
  if (typeof total === "number" && total > 0 && fetched < total) {
    // Stream fetch can legitimately return fewer rows than the summary
    // total (hidden/deleted), so only block sealing when we clearly hit
    // our own cap; the caller passes truncated=true in that case.
    return true;
  }
  return true;
}

/** Union required fields with whatever the Page already subscribed. */
export function buildSubscribedFields(existingFields) {
  const out = [];
  for (const field of [...(existingFields || []), ...REQUIRED_PAGE_WEBHOOK_FIELDS]) {
    const name = String(field || "").trim();
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

/**
 * Extract feed comment events from one webhook entry. Returns safe,
 * dedupe-ready records for direct ingest of exactly that event; this
 * never authorizes a background/global scan.
 */
export function extractFeedCommentEvents(entry) {
  const pageId = String(entry?.id || "");
  const events = [];
  for (const change of entry?.changes || []) {
    if (change?.field && change.field !== "feed") continue;
    const v = change?.value || {};
    if (v.item !== "comment" || !v.comment_id) continue;
    events.push({
      pageId,
      commentId: String(v.comment_id),
      postId: String(v.post_id || ""),
      parentId: v.parent_id ? String(v.parent_id) : null,
      verb: String(v.verb || "add"),
      message: String(v.message || ""),
      fromId: String(v.from?.id || ""),
      fromName: String(v.from?.name || ""),
      createdTime: v.created_time ? Number(v.created_time) * 1000 : null,
    });
  }
  return events;
}

/** Dedupe comments by id, keeping the last copy (edits win). */
export function dedupeComments(comments) {
  const byId = new Map();
  for (const comment of comments || []) {
    if (!comment?.id) continue;
    byId.set(String(comment.id), comment);
  }
  return [...byId.values()];
}

/**
 * Cursor pagination collector shared by ads/comments/account listing.
 * fetchPage(after) must return a Graph-style { data, paging } payload.
 * truncated=true when maxItems/maxPages stopped us while Meta still
 * had another page — callers must surface that instead of sealing.
 */
export async function collectPaginated(fetchPage, { maxItems = 1000, maxPages = 50 } = {}) {
  const items = [];
  let after;
  let truncated = false;
  let pages = 0;
  for (let page = 0; page < maxPages; page++) {
    const data = await fetchPage(after);
    pages++;
    const batch = data?.data || [];
    items.push(...batch);
    after = data?.paging?.cursors?.after;
    if (!after || batch.length === 0) break;
    if (items.length >= maxItems) {
      truncated = true;
      break;
    }
    if (page === maxPages - 1) truncated = true;
  }
  return { items, truncated, pages };
}

/** Rank comment sources so discovery can upgrade but never downgrade. */
export function commentSourceRank(sourceKind) {
  if (sourceKind === "ad_comment") return 3;
  if (sourceKind === "dark_post_comment") return 2;
  if (sourceKind === "comment") return 1;
  return 0;
}

/**
 * Classify a post discovered with the Page token. The ad account that
 * paid for an ad does not own its comments: the post carries the Page
 * identity, so Page edges/webhook are sufficient for ingestion.
 */
export function classifyPagePostSource(post, discoveryEdge = "") {
  if (discoveryEdge === "ads_posts") return "ad_comment";
  if (post?.is_published === false) return "dark_post_comment";
  return "comment";
}

/**
 * A Page edge can contain visitor/tagged posts. Only ingest posts that
 * demonstrably belong to the Page being synced.
 */
export function pagePostBelongsToPage(post, pageId) {
  const expected = String(pageId || "");
  if (!expected || !post?.id) return false;
  if (post.from?.id) return String(post.from.id) === expected;
  return String(post.id).split("_")[0] === expected;
}

/** Group feed events by Page+post so one webhook batch fetches once. */
export function groupFeedCommentEvents(events) {
  const groups = new Map();
  for (const event of events || []) {
    if (!event?.pageId || !event?.commentId) continue;
    const postId = String(event.postId || "");
    const key = `${event.pageId}:${postId || event.commentId}`;
    const group = groups.get(key) || {
      pageId: String(event.pageId),
      postId,
      events: [],
    };
    if (!group.events.some((x) => x.commentId === event.commentId && x.verb === event.verb)) {
      group.events.push(event);
    }
    groups.set(key, group);
  }
  return [...groups.values()];
}

/**
 * Assign every comment to exactly one customer thread on one post.
 * Known commenter identity wins (same customer, many top-level comments
 * on the same post stay together). When Meta omits `from` (current Page
 * token does), each top-level comment root is its own thread so two
 * different customers are never merged just because identity is absent.
 * Page replies inherit the root customer's thread.
 */
export function assignCommentThreads(comments, pageId) {
  const rows = dedupeComments(comments || []);
  const byId = new Map(rows.map((c) => [String(c.id), c]));
  const rootOf = (comment) => {
    let cur = comment;
    const seen = new Set();
    while (cur?.parent?.id && !seen.has(String(cur.id))) {
      seen.add(String(cur.id));
      const parent = byId.get(String(cur.parent.id));
      if (!parent) return String(cur.parent.id);
      cur = parent;
    }
    return String(cur.id);
  };
  const identityOf = (comment) => {
    const id = String(comment?.from?.id || comment?._knownFromId || "");
    return id && id !== String(pageId) ? id : "";
  };
  const isPage = (comment) =>
    String(comment?.from?.id || comment?._knownFromId || "") === String(pageId) ||
    comment?._knownSenderType === "AGENT";
  const rootIdentity = new Map();
  for (const comment of rows) {
    const rootId = rootOf(comment);
    const identity = identityOf(comment);
    if (identity && !rootIdentity.has(rootId)) rootIdentity.set(rootId, identity);
  }
  return rows.map((comment) => {
    const rootId = rootOf(comment);
    const ownIdentity = identityOf(comment);
    const page = isPage(comment);
    const threadIdentity = page
      ? rootIdentity.get(rootId) || ""
      : ownIdentity || (comment.parent?.id ? rootIdentity.get(rootId) || "" : "");
    const threadKey = threadIdentity
      ? `user:${threadIdentity}`
      : page && !comment.parent?.id
        ? `page:${pageId}`
        : `root:${rootId}`;
    return {
      ...comment,
      _commentRootId: rootId,
      _commentParentId: comment.parent?.id ? String(comment.parent.id) : null,
      _commenterId: threadIdentity || null,
      _threadKey: threadKey,
      _isPageComment: page,
    };
  });
}

export function commentConversationId(pageId, postId, threadKey) {
  return `fb_comment_${pageId}_${postId}_${String(threadKey).replace(/[^a-zA-Z0-9_-]/g, "_")}`;
}

export function commentCustomerId(pageId, threadKey) {
  const key = String(threadKey || "");
  if (key.startsWith("user:")) return `fb_commenter_${pageId}_${key.slice(5)}`;
  if (key.startsWith("page:")) return `fb_comment_page_${pageId}`;
  return `fb_comment_root_${key.replace(/^root:/, "")}`;
}
