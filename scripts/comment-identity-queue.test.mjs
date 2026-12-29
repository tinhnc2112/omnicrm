import assert from "node:assert/strict";
import {
  claimCommentIdentityGroups,
  commentIdentityBackoffMs,
  commentIdentityQueueStats,
  completeCommentIdentityJobs,
  emptyCommentIdentityQueue,
  enqueueCommentIdentityJobs,
  failCommentIdentityGroup,
  parseCommentIdentityQueue,
  pruneCommentIdentityJobs,
} from "../src/lib/commentIdentityQueueLogic.js";

const now = 1_700_000_000_000;
const unknown = [
  { id: "fb_comment_p1_c1", pageId: "111", postId: "111_1", commentIds: ["111_11"] },
  { id: "fb_comment_p1_c2", pageId: "111", postId: "111_1", commentIds: ["111_12"] },
  { id: "fb_comment_p2_c3", pageId: "111", postId: "111_2", commentIds: ["111_21"] },
];

// Enqueue + bền vững qua JSON (restart)
let queue = emptyCommentIdentityQueue();
assert.equal(enqueueCommentIdentityJobs(queue, unknown, now), 3);
queue = parseCommentIdentityQueue(JSON.stringify(queue));
assert.equal(Object.keys(queue.jobs).length, 3);

// Enqueue lại không reset backoff/attempts
queue.jobs["fb_comment_p1_c1"].attempts = 2;
queue.jobs["fb_comment_p1_c1"].nextAttemptAt = now + 999_000;
assert.equal(enqueueCommentIdentityJobs(queue, unknown, now + 1000), 0);
assert.equal(queue.jobs["fb_comment_p1_c1"].attempts, 2);

// Claim: nhóm có job chưa tới hạn bị giữ lại, nhóm còn lại được nhận + lease
let claimed = claimCommentIdentityGroups(queue, { now: now + 2000, token: "tab-a" });
assert.equal(claimed.length, 1);
assert.equal(claimed[0].postId, "111_2");

// Tab khác không claim trùng nhóm đang lease
claimed = claimCommentIdentityGroups(queue, { now: now + 3000, token: "tab-b" });
assert.equal(claimed.length, 0);

// Lỗi -> backoff giãn cách, nhả lease
failCommentIdentityGroup(queue, ["fb_comment_p2_c3"], "timeout", {
  now: now + 4000, leaseToken: "tab-a", random: () => 0,
});
assert.equal(queue.jobs["fb_comment_p2_c3"].attempts, 1);
assert.equal(queue.jobs["fb_comment_p2_c3"].nextAttemptAt, now + 4000 + 5 * 60 * 1000);
assert.equal(commentIdentityBackoffMs(2, () => 0), 15 * 60 * 1000);
assert.equal(commentIdentityBackoffMs(99, () => 0), 12 * 60 * 60 * 1000);

// Manual bỏ qua backoff nhưng vẫn tôn trọng lease
claimed = claimCommentIdentityGroups(queue, { now: now + 5000, manual: true, token: "tab-c" });
assert.equal(claimed.length, 2);

// Hoàn thành -> xóa job, đếm khôi phục
assert.equal(completeCommentIdentityJobs(queue, ["fb_comment_p1_c1", "fb_comment_p1_c2"], now + 6000), 2);
assert.equal(queue.totalRecovered, 2);

// Prune job đã đủ danh tính
assert.equal(pruneCommentIdentityJobs(queue, []), 1);
assert.equal(commentIdentityQueueStats(queue, now).queued, 0);

console.log("comment-identity-queue: all tests passed");
