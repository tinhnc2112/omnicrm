import {
  isPlaceholderAvatar,
  isPlaceholderCustomerName,
} from "@/lib/commentIdentityLogic.js";
import {
  COMMENT_IDENTITY_QUEUE_KEY,
  claimCommentIdentityGroups,
  commentIdentityQueueStats,
  completeCommentIdentityJobs,
  enqueueCommentIdentityJobs,
  failCommentIdentityGroup,
  parseCommentIdentityQueue,
  pruneCommentIdentityJobs,
} from "@/lib/commentIdentityQueueLogic.js";

// Hàng đợi khôi phục tên/avatar bình luận lưu bền vững trong AppConfig:
// restart app/máy không mất việc, bình luận cũ/mới thiếu danh tính đều
// tự vào hàng đợi, client nền tự nhận việc khi Extension sẵn sàng.

export async function loadCommentIdentityQueue(prisma: any) {
  const row = await prisma.appConfig
    .findUnique({ where: { key: COMMENT_IDENTITY_QUEUE_KEY } })
    .catch(() => null);
  return parseCommentIdentityQueue(row?.value);
}

export async function saveCommentIdentityQueue(prisma: any, queue: any) {
  await prisma.appConfig.upsert({
    where: { key: COMMENT_IDENTITY_QUEUE_KEY },
    create: { key: COMMENT_IDENTITY_QUEUE_KEY, value: JSON.stringify(queue) },
    update: { value: JSON.stringify(queue) },
  });
}

// Quét DB tìm hội thoại bình luận thiếu tên/avatar/UID, đưa vào hàng đợi
// và dọn job đã đủ danh tính. Gọi từ API identity (client nền gọi định kỳ),
// đồng bộ bình luận và webhook đều được phủ vì lần gọi kế tiếp tự enqueue.
export async function enqueueUnknownCommentIdentities(prisma: any) {
  const conversations = await prisma.conversation.findMany({
    where: { id: { startsWith: "fb_comment_" }, adOrPostId: { not: null } },
    orderBy: { lastMessageAt: "desc" },
    select: {
      id: true,
      adOrPostId: true,
      commenterExternalId: true,
      channel: { select: { externalId: true } },
      customer: { select: { name: true, avatar: true, fbGlobalUid: true } },
      messages: {
        where: { senderType: "CUSTOMER" },
        orderBy: [{ createdAt: "asc" }, { seq: "asc" }],
        select: { id: true },
      },
    },
  });
  const unknown = conversations
    .filter(
      (c: any) =>
        isPlaceholderCustomerName(c.customer.name) ||
        isPlaceholderAvatar(c.customer.avatar) ||
        !c.customer.fbGlobalUid ||
        !c.commenterExternalId
    )
    .map((c: any) => ({
      id: c.id,
      pageId: c.channel.externalId,
      postId: c.adOrPostId,
      commentIds: c.messages.map((m: any) => m.id).filter((id: string) => /^\d+_\d+$/.test(id)),
    }));

  const queue = await loadCommentIdentityQueue(prisma);
  const added = enqueueCommentIdentityJobs(queue, unknown);
  const pruned = pruneCommentIdentityJobs(queue, unknown.map((c: any) => c.id));
  if (added || pruned) await saveCommentIdentityQueue(prisma, queue);
  return { queue, totalConversations: conversations.length, unknownConversations: unknown.length };
}

export async function claimDueCommentIdentityGroups(
  prisma: any,
  options: { manual?: boolean; maxGroups?: number } = {}
) {
  const { queue, totalConversations, unknownConversations } =
    await enqueueUnknownCommentIdentities(prisma);
  const groups = claimCommentIdentityGroups(queue, options);
  if (groups.length) await saveCommentIdentityQueue(prisma, queue);
  return {
    totalConversations,
    unknownConversations,
    groups,
    stats: commentIdentityQueueStats(queue),
  };
}

export async function completeCommentIdentityConversations(prisma: any, conversationIds: string[]) {
  if (!conversationIds.length) return 0;
  const queue = await loadCommentIdentityQueue(prisma);
  const done = completeCommentIdentityJobs(queue, conversationIds);
  if (done) await saveCommentIdentityQueue(prisma, queue);
  return done;
}

export async function failCommentIdentityConversations(
  prisma: any,
  conversationIds: string[],
  error: string,
  leaseToken?: string
) {
  if (!conversationIds.length) return { failed: 0, stats: null as any };
  const queue = await loadCommentIdentityQueue(prisma);
  const failed = failCommentIdentityGroup(queue, conversationIds, error, { leaseToken });
  if (failed) await saveCommentIdentityQueue(prisma, queue);
  return { failed, stats: commentIdentityQueueStats(queue) };
}
