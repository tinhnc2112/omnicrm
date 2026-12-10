// Pure decision logic for sync/webhook reliability. Kept dependency-free
// so scripts can exercise the exact rules the store/routes use.

export function clampLimit(value, fallback, max) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return Math.min(fallback, max);
  return Math.min(max, Math.max(1, Math.floor(n)));
}

export function pageConversationIdentity(pageId, psid) {
  return {
    pageId: String(pageId || ""),
    psid: String(psid || ""),
    channelId: `fb_${pageId}`,
    customerId: `fb_cust_${psid}`,
    pageConvId: `fb_conv_${pageId}_${psid}`,
    legacyConvId: `fb_conv_${psid}`,
  };
}

/**
 * Pick the conversation that belongs to THIS Page + customer.
 * A row matched only by customerId is never acceptable: the same
 * customer can talk to several Pages (and have comment threads), so
 * customerId alone is ambiguous and can attach a message to the
 * wrong Page/channel. Legacy fb_conv_<psid> rows are accepted only
 * when their channel does not belong to a different Page.
 */
export function pickPageConversation(rows, identity) {
  const list = Array.isArray(rows) ? rows : [];
  const exact = list.find((r) => r && r.id === identity.pageConvId);
  if (exact) return exact;
  const legacy = list.find((r) => r && r.id === identity.legacyConvId);
  if (!legacy) return null;
  const channelId = legacy.channelId || "";
  if (channelId && channelId !== identity.channelId) return null;
  if (legacy.customerId && legacy.customerId !== identity.customerId) return null;
  return legacy;
}

/** Message ids from `rawIds` not present in one of the allowed conversations. */
export function missingMessageIds(rawIds, existingRows, allowedConversationIds) {
  const allowed = new Set(allowedConversationIds || []);
  const present = new Set();
  for (const row of existingRows || []) {
    if (row && allowed.has(row.conversationId)) present.add(String(row.id));
  }
  const missing = [];
  for (const id of rawIds || []) {
    if (!id) continue;
    if (!present.has(String(id))) missing.push(String(id));
  }
  return missing;
}

/**
 * A raw Graph conversation counts as already merged only when its
 * timestamp matches AND every raw message id is present in the
 * page/legacy conversation. Counting rows is not enough: an equal
 * count can hide a missing id (e.g. a system/SPX row inflating the
 * count, or a message stored under the wrong conversation).
 */
export function isRawConversationMerged({
  rawTime,
  dbTime,
  rawMessageIds,
  existingRows,
  allowedConversationIds,
}) {
  if (!rawTime || dbTime !== rawTime) return false;
  return (
    missingMessageIds(rawMessageIds, existingRows, allowedConversationIds)
      .length === 0
  );
}

/**
 * Worker pull watermark: advance only over the contiguous prefix of
 * successfully merged rows (oldest first). The first failure stops
 * advancement, and the watermark never reaches the failed row's
 * timestamp, so the next pull (created_at > watermark) retries it.
 * Rows sharing the failed timestamp are not skipped either.
 */
export function advanceContiguousWatermark(since, outcomes) {
  const sorted = [...(outcomes || [])].sort(
    (a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0)
  );
  let watermark = Number(since) || 0;
  let failed = 0;
  for (const row of sorted) {
    const ts = Number(row.createdAt || 0);
    if (!row.ok) {
      failed++;
      // Never advance to (or past) a failed row's timestamp. If an
      // earlier success shared that timestamp, step back below it by
      // keeping the previous distinct watermark value.
      if (watermark >= ts && ts > 0) {
        const prevDistinct = sorted
          .filter((r) => r.ok && Number(r.createdAt || 0) < ts)
          .map((r) => Number(r.createdAt || 0));
        watermark = Math.max(
          Number(since) || 0,
          prevDistinct.length ? Math.max(...prevDistinct) : 0
        );
        if (watermark >= ts) watermark = Math.max(0, ts - 1);
      }
      break;
    }
    if (ts > watermark) watermark = ts;
  }
  // Failures after the first are still failures for reporting, even
  // though processing may have continued past them.
  failed = sorted.filter((r) => !r.ok).length;
  return { watermark, failed, complete: failed === 0 };
}

/**
 * Delta cursor decision. `rows` are conversations ordered by
 * (updatedAt asc, id asc), fetched with take = limit + 1.
 * When truncated, the cursor stops at the last returned row and
 * carries its id so same-millisecond rows are not skipped. When not
 * truncated, the cursor is the query start time (not "now" after the
 * query), so rows updated during the query are re-read next poll.
 */
export function deltaCursorDecision(rows, limit, queryStartedAt) {
  const list = Array.isArray(rows) ? rows : [];
  const hasMore = list.length > limit;
  const page = hasMore ? list.slice(0, limit) : list;
  if (!hasMore) {
    return { page, hasMore: false, serverTime: queryStartedAt, nextSinceId: "" };
  }
  const last = page[page.length - 1];
  const lastMs = last ? new Date(last.updatedAt).getTime() : queryStartedAt;
  return {
    page,
    hasMore: true,
    serverTime: Number.isFinite(lastMs) ? lastMs : queryStartedAt,
    nextSinceId: last ? String(last.id) : "",
  };
}

// --- Sync lease (owner + fencing) -------------------------------------
// Stored value is JSON {owner, until, fence}. Legacy values are a bare
// ISO timestamp (no owner); they can only be taken over once expired.

export function parseLeaseValue(value) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === "object" && parsed.until) {
      return {
        owner: String(parsed.owner || ""),
        until: Number(parsed.until) || 0,
        fence: Number(parsed.fence) || 0,
        raw: value,
      };
    }
  } catch {
    // fall through to legacy ISO handling
  }
  const until = new Date(value).getTime();
  if (Number.isFinite(until) && until > 0) {
    return { owner: "", until, fence: 0, raw: value };
  }
  return null;
}

export function encodeLeaseValue({ owner, until, fence }) {
  return JSON.stringify({ owner, until, fence });
}

export function leaseIsHeld(lease, nowMs) {
  return Boolean(lease && lease.until > nowMs);
}

/**
 * Manual-sync progress is bound to a Page id, not just an index into
 * the connected-pages list (which can reorder between chunks). If the
 * saved page moved, reindex to it; if it disappeared, restart rather
 * than applying its Graph cursor to a different Page.
 */
export function resolveProgressPage(progress, pageIds) {
  const ids = Array.isArray(pageIds) ? pageIds : [];
  if (!progress || !progress.pageId) {
    // Legacy progress without page binding: only trust it when the
    // cursor is empty (nothing page-specific to misapply).
    if (progress && !progress.after && !(progress.scannedThisPage > 0)) {
      return { action: "keep", pageIdx: progress.pageIdx || 0 };
    }
    return progress ? { action: "reset", pageIdx: 0 } : { action: "keep", pageIdx: 0 };
  }
  const idx = ids.indexOf(progress.pageId);
  if (idx === -1) return { action: "reset", pageIdx: 0 };
  if (idx === progress.pageIdx) return { action: "keep", pageIdx: idx };
  return { action: "reindex", pageIdx: idx };
}

/**
 * Honest per-phase outcome for manual sync. A phase that errored,
 * was skipped, truncated, or left work behind is NOT a success.
 */
export function phaseOutcome(phase, payload) {
  const p = payload || {};
  const warnings = [];
  let complete = true;
  if (phase === "worker") {
    if (p.error) { complete = false; warnings.push(`Kéo tin Worker lỗi: ${p.error}`); }
    else if (p.skipped) { complete = false; warnings.push("Kéo tin Worker bị bỏ qua ở lượt này."); }
    if (Number(p.failed) > 0) { complete = false; warnings.push(`Có ${p.failed} tin Worker chưa hợp nhất được.`); }
    if (p.incomplete) complete = false;
  } else if (phase === "comments") {
    if (p.error || p.commentError) { complete = false; warnings.push(`Bình luận lỗi: ${p.error || p.commentError}`); }
    const w = p.warnings || p.commentWarnings || [];
    if (Array.isArray(w) && w.length) { complete = false; warnings.push(...w); }
    if (p.skippedCooldown) { complete = false; warnings.push("Bình luận đang trong thời gian chờ, chưa đồng bộ."); }
    if (p.incomplete) complete = false;
    const pages = p.pages || p.commentPages || [];
    if (Array.isArray(pages) && pages.some((x) => x && (x.error || (x.errors && x.errors.length)))) {
      complete = false;
    }
  } else if (phase === "reconcile") {
    const r = p.reconcile || p;
    if (r.error) { complete = false; warnings.push(`Quét tạo đơn lỗi: ${r.error}`); }
    if (r.scannedTruncated) { complete = false; warnings.push("Quét tạo đơn bị cắt ở giới hạn, chưa quét đủ."); }
    if (r.incomplete) complete = false;
  } else if (phase === "spx") {
    const s = p.spxTracking || p;
    if (s.ok === false) { complete = false; warnings.push(`SPX lỗi: ${s.lastError || s.reason || "không rõ"}`); }
    if (s.skipped) { complete = false; warnings.push("SPX bị bỏ qua ở lượt này (đang có lượt khác chạy hoặc chưa tới hạn)."); }
    if (s.stale) { complete = false; warnings.push("Hành trình SPX chưa cập nhật mới."); }
    if (Number(s.refresh?.failed) > 0) { complete = false; warnings.push(`Có ${s.refresh.failed} vận đơn SPX cập nhật lỗi.`); }
    if (s.refresh?.cookieExpired) { complete = false; warnings.push("Cookie SPX đã hết hạn."); }
  } else if (phase === "conversations") {
    if (p.busy) { complete = false; warnings.push("Đồng bộ hội thoại đang có lượt khác chạy."); }
    if (!p.done) complete = false;
    if (p.incomplete || p.conversationSync?.incomplete) {
      complete = false;
      warnings.push("Hội thoại chưa đồng bộ đủ. Bấm Đồng bộ lại.");
    }
  }
  return { complete, success: complete, warnings: [...new Set(warnings)] };
}
