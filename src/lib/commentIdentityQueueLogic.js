// Hàng đợi bền vững khôi phục tên/avatar người bình luận.
// Logic thuần (không DB) để test riêng: enqueue, claim có lease chống
// chạy trùng giữa các tab, backoff giãn cách khi lỗi/timeout, thống kê.

export const COMMENT_IDENTITY_QUEUE_KEY = "comment_identity_queue_v1";

// Giãn cách thử lại: 5p -> 15p -> 1h -> 4h -> 12h (trần), cộng jitter
// tối đa 20% để nhiều bài không dồn quét Facebook cùng lúc.
export const COMMENT_IDENTITY_BACKOFF_MS = [
  5 * 60 * 1000,
  15 * 60 * 1000,
  60 * 60 * 1000,
  4 * 60 * 60 * 1000,
  12 * 60 * 60 * 1000,
];

export function commentIdentityBackoffMs(attempts, random = Math.random) {
  const idx = Math.min(Math.max(attempts - 1, 0), COMMENT_IDENTITY_BACKOFF_MS.length - 1);
  const base = COMMENT_IDENTITY_BACKOFF_MS[idx];
  return Math.round(base * (1 + random() * 0.2));
}

export function emptyCommentIdentityQueue() {
  return { version: 1, jobs: {}, lastSuccessAt: null, lastRunAt: null, totalRecovered: 0 };
}

export function parseCommentIdentityQueue(raw) {
  if (!raw) return emptyCommentIdentityQueue();
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== "object" || !parsed.jobs || typeof parsed.jobs !== "object") {
      return emptyCommentIdentityQueue();
    }
    return {
      version: 1,
      jobs: parsed.jobs,
      lastSuccessAt: parsed.lastSuccessAt || null,
      lastRunAt: parsed.lastRunAt || null,
      totalRecovered: Number(parsed.totalRecovered || 0),
    };
  } catch {
    return emptyCommentIdentityQueue();
  }
}

// Đưa các hội thoại thiếu danh tính vào hàng đợi. Job đã có giữ nguyên
// attempts/nextAttemptAt (không reset backoff mỗi lần mở Hộp thư),
// chỉ cập nhật commentIds mới nhất.
export function enqueueCommentIdentityJobs(queue, unknownConversations, now = Date.now()) {
  let added = 0;
  for (const c of unknownConversations || []) {
    if (!c?.id || !c.pageId || !c.postId) continue;
    const existing = queue.jobs[c.id];
    if (existing) {
      existing.commentIds = [...new Set([...(existing.commentIds || []), ...(c.commentIds || [])])];
      existing.updatedAt = now;
      continue;
    }
    queue.jobs[c.id] = {
      conversationId: c.id,
      pageId: c.pageId,
      postId: c.postId,
      commentIds: [...new Set(c.commentIds || [])],
      attempts: 0,
      nextAttemptAt: now,
      leaseUntil: 0,
      leaseToken: "",
      lastError: "",
      createdAt: now,
      updatedAt: now,
    };
    added++;
  }
  return added;
}

// Xóa job của hội thoại đã đủ danh tính (không còn trong danh sách unknown).
export function pruneCommentIdentityJobs(queue, unknownIds) {
  const keep = new Set(unknownIds || []);
  let removed = 0;
  for (const id of Object.keys(queue.jobs)) {
    if (!keep.has(id)) {
      delete queue.jobs[id];
      removed++;
    }
  }
  return removed;
}

// Nhận việc theo nhóm bài (pageId+postId): chỉ nhóm tới hạn và không bị
// tab khác giữ lease. manual=true bỏ qua nextAttemptAt (nút dự phòng)
// nhưng vẫn tôn trọng lease chống chạy trùng.
export function claimCommentIdentityGroups(queue, options = {}) {
  const now = options.now ?? Date.now();
  const manual = Boolean(options.manual);
  const maxGroups = options.maxGroups ?? 3;
  const leaseMs = options.leaseMs ?? 10 * 60 * 1000;
  const token = options.token || `lease-${now}-${Math.random().toString(36).slice(2, 10)}`;

  const groups = new Map();
  for (const job of Object.values(queue.jobs)) {
    const key = `${job.pageId}:${job.postId}`;
    if (!groups.has(key)) {
      groups.set(key, {
        pageId: job.pageId,
        postId: job.postId,
        conversationIds: [],
        commentIds: [],
        due: true,
        nextAttemptAt: 0,
      });
    }
    const group = groups.get(key);
    group.conversationIds.push(job.conversationId);
    group.commentIds.push(...(job.commentIds || []));
    if (job.leaseUntil > now && job.leaseToken !== token) group.due = false;
    if (!manual && job.nextAttemptAt > now) group.due = false;
    group.nextAttemptAt = Math.max(group.nextAttemptAt, job.nextAttemptAt || 0);
  }

  const claimed = [...groups.values()]
    .filter((g) => g.due)
    .sort((a, b) => b.conversationIds.length - a.conversationIds.length)
    .slice(0, maxGroups);

  for (const group of claimed) {
    group.commentIds = [...new Set(group.commentIds)];
    group.leaseToken = token;
    for (const id of group.conversationIds) {
      const job = queue.jobs[id];
      if (job) {
        job.leaseUntil = now + leaseMs;
        job.leaseToken = token;
        job.updatedAt = now;
      }
    }
  }
  if (claimed.length) queue.lastRunAt = now;
  return claimed;
}

// Nhóm quét lỗi/timeout/không ra tác giả: tăng attempts, hẹn thử lại
// theo backoff, nhả lease. Chỉ áp cho job đúng leaseToken (nếu có).
export function failCommentIdentityGroup(queue, conversationIds, error, options = {}) {
  const now = options.now ?? Date.now();
  let failed = 0;
  for (const id of conversationIds || []) {
    const job = queue.jobs[id];
    if (!job) continue;
    if (options.leaseToken && job.leaseToken && job.leaseToken !== options.leaseToken) continue;
    job.attempts = Number(job.attempts || 0) + 1;
    job.nextAttemptAt = now + commentIdentityBackoffMs(job.attempts, options.random);
    job.leaseUntil = 0;
    job.leaseToken = "";
    job.lastError = String(error || "Không quét được tên/avatar").slice(0, 300);
    job.updatedAt = now;
    failed++;
  }
  return failed;
}

// Hội thoại đã khôi phục đủ tên/avatar/UID: xóa khỏi hàng đợi.
export function completeCommentIdentityJobs(queue, conversationIds, now = Date.now()) {
  let done = 0;
  for (const id of conversationIds || []) {
    if (queue.jobs[id]) {
      delete queue.jobs[id];
      done++;
    }
  }
  if (done) {
    queue.lastSuccessAt = now;
    queue.totalRecovered = Number(queue.totalRecovered || 0) + done;
  }
  return done;
}

export function commentIdentityQueueStats(queue, now = Date.now()) {
  const jobs = Object.values(queue.jobs);
  const waiting = jobs.filter((j) => j.nextAttemptAt > now && !(j.leaseUntil > now)).length;
  const running = jobs.filter((j) => j.leaseUntil > now).length;
  const due = jobs.length - waiting - running;
  const nextRetryAt = waiting
    ? Math.min(...jobs.filter((j) => j.nextAttemptAt > now).map((j) => j.nextAttemptAt))
    : null;
  return {
    queued: jobs.length,
    due,
    waiting,
    running,
    nextRetryAt,
    lastSuccessAt: queue.lastSuccessAt,
    lastRunAt: queue.lastRunAt,
    totalRecovered: Number(queue.totalRecovered || 0),
  };
}
