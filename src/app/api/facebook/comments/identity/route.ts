import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/authToken";
import { getPrisma } from "@/lib/prisma";
import {
  commentAuthorMatchesConversation,
  isPlaceholderAvatar,
  isPlaceholderCustomerName,
  normalizeCommentAuthor,
} from "@/lib/commentIdentityLogic.js";
import {
  claimDueCommentIdentityGroups,
  completeCommentIdentityConversations,
  failCommentIdentityConversations,
} from "@/lib/commentIdentityQueue";

async function requireSession(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value || "";
  return verifySession(token);
}

// GET: tự đưa mọi hội thoại bình luận thiếu danh tính vào hàng đợi bền
// vững rồi nhận tối đa 3 nhóm bài tới hạn (lease chống tab khác quét
// trùng). Client nền gọi định kỳ nên anh không phải bấm quét; ?manual=1
// là nút dự phòng, bỏ qua thời gian chờ backoff nhưng vẫn giữ lease.
export async function GET(req: NextRequest) {
  if (!(await requireSession(req))) {
    return NextResponse.json({ success: false, error: "Cần đăng nhập nhân viên." }, { status: 401 });
  }
  const prisma = getPrisma();
  const manual = req.nextUrl.searchParams.get("manual") === "1";
  const result = await claimDueCommentIdentityGroups(prisma, { manual, maxGroups: 3 });
  return NextResponse.json({ success: true, ...result });
}

async function mergeSameAuthorPost(prisma: any, pageId: string, postId: string, authorId: string) {
  const rows = await prisma.conversation.findMany({
    where: {
      id: { startsWith: "fb_comment_" },
      adOrPostId: postId,
      commenterExternalId: authorId,
      channel: { externalId: pageId },
    },
    orderBy: { createdAt: "asc" },
    include: { tags: true },
  });
  if (rows.length < 2) return 0;
  const keep = rows[0];
  const others = rows.slice(1);
  await prisma.$transaction(async (tx: any) => {
    for (const other of others) {
      await tx.message.updateMany({ where: { conversationId: other.id }, data: { conversationId: keep.id } });
      for (const tag of other.tags) {
        await tx.conversationTag.upsert({
          where: { conversationId_tagId: { conversationId: keep.id, tagId: tag.tagId } },
          create: { conversationId: keep.id, tagId: tag.tagId },
          update: {},
        });
      }
      await tx.conversation.delete({ where: { id: other.id } });
    }
    const latest = [...rows].sort((a, b) => +new Date(b.lastMessageAt) - +new Date(a.lastMessageAt))[0];
    await tx.conversation.update({
      where: { id: keep.id },
      data: {
        snippet: latest.snippet,
        lastMessageAt: latest.lastMessageAt,
        unreadCount: rows.reduce((sum: number, r: any) => sum + (r.unreadCount || 0), 0),
        hasPhone: rows.some((r: any) => r.hasPhone),
        hasOrder: rows.some((r: any) => r.hasOrder),
        lastMessageSenderType: latest.lastMessageSenderType,
      },
    });
  });
  return others.length;
}

export async function POST(req: NextRequest) {
  if (!(await requireSession(req))) {
    return NextResponse.json({ success: false, error: "Cần đăng nhập nhân viên." }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const prisma = getPrisma();

  // Nhóm quét lỗi/timeout/không ra tác giả: ghi backoff vào hàng đợi để
  // tự thử lại giãn cách, không cần anh bấm quét lại.
  if (Array.isArray(body.failures) && body.failures.length) {
    let failed = 0;
    let stats: any = null;
    for (const failure of body.failures.slice(0, 20)) {
      const ids = (Array.isArray(failure?.conversationIds) ? failure.conversationIds : [])
        .map((id: any) => String(id))
        .filter((id: string) => id.startsWith("fb_comment_"))
        .slice(0, 500);
      const result = await failCommentIdentityConversations(
        prisma,
        ids,
        String(failure?.error || "Không quét được tên/avatar"),
        failure?.leaseToken ? String(failure.leaseToken) : undefined
      );
      failed += result.failed;
      stats = result.stats;
    }
    return NextResponse.json({ success: true, failed, stats });
  }

  const authors = (Array.isArray(body.authors) ? body.authors : [])
    .map(normalizeCommentAuthor)
    .filter(Boolean)
    .slice(0, 1000);
  if (!authors.length) {
    return NextResponse.json({ success: false, error: "Extension chưa trả tên/avatar hợp lệ." }, { status: 400 });
  }
  let updatedConversations = 0;
  let updatedCustomers = 0;
  let withAvatar = 0;
  let skipped = 0;
  const mergeKeys = new Set<string>();
  const recoveredIds = new Set<string>();

  for (const author of authors as any[]) {
    const message = await prisma.message.findUnique({
      where: { id: author.commentId },
      select: { id: true, senderType: true, conversationId: true },
    });
    if (!message) { skipped++; continue; }
    const conversation = await prisma.conversation.findUnique({
      where: { id: message.conversationId },
      include: { channel: true, customer: true },
    });
    if (!conversation || !commentAuthorMatchesConversation(author, conversation, message)) { skipped++; continue; }

    const customerPatch: any = {
      fbGlobalUid: author.authorId,
      fbProfileUrl: author.profileUrl,
    };
    if (isPlaceholderCustomerName(conversation.customer.name)) customerPatch.name = author.name;
    if (author.avatarUrl && isPlaceholderAvatar(conversation.customer.avatar)) {
      customerPatch.avatar = author.avatarUrl;
      withAvatar++;
    }
    await prisma.$transaction(async (tx: any) => {
      await tx.customer.update({ where: { id: conversation.customerId }, data: customerPatch });
      await tx.conversation.update({
        where: { id: conversation.id },
        data: { commenterExternalId: author.authorId },
      });
      await tx.message.updateMany({
        where: { conversationId: conversation.id, senderType: "CUSTOMER" },
        data: { senderName: author.name, senderExternalId: author.authorId },
      });
      await tx.order.updateMany({
        where: { customerId: conversation.customerId, customerName: "Khách bình luận" },
        data: { customerName: author.name },
      });
    });
    updatedConversations++;
    updatedCustomers++;
    // Chỉ coi là khôi phục xong khi có cả tên thật và avatar thật;
    // thiếu avatar thì job ở lại hàng đợi để tự quét bổ sung sau.
    const hasRealName = !isPlaceholderCustomerName(
      customerPatch.name || conversation.customer.name
    );
    const hasRealAvatar = !isPlaceholderAvatar(
      customerPatch.avatar || conversation.customer.avatar
    );
    if (hasRealName && hasRealAvatar) recoveredIds.add(conversation.id);
    mergeKeys.add(`${conversation.channel.externalId}|${conversation.adOrPostId}|${author.authorId}`);
  }

  let mergedConversations = 0;
  for (const key of mergeKeys) {
    const [pageId, postId, authorId] = key.split("|");
    mergedConversations += await mergeSameAuthorPost(prisma, pageId, postId, authorId);
  }
  const completedJobs = await completeCommentIdentityConversations(prisma, [...recoveredIds]);
  return NextResponse.json({
    success: true,
    received: authors.length,
    updatedConversations,
    updatedCustomers,
    withAvatar,
    mergedConversations,
    completedJobs,
    skipped,
  });
}
