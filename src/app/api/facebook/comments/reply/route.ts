import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/authToken";
import { getFbWebhookConfig } from "@/lib/webhookConfig";
import { getPrisma } from "@/lib/prisma";
import { metaClient, isMetaUncertainOutcome } from "@/lib/metaFacebookClient";
import { appendSentCommentReply } from "@/lib/realConversationsStore";
import { sanitizeMetaError } from "@/lib/facebookAdsLogic.js";

export async function POST(req: NextRequest) {
  try {
    const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
    if (!session) {
      return NextResponse.json({ success: false, error: "Cần đăng nhập nhân viên để trả lời bình luận." }, { status: 401 });
    }
    const body = await req.json().catch(() => ({}));
    const conversationId = String(body.conversationId || "");
    const text = String(body.text || "").trim();
    const mode = body.mode === "private" ? "private" : "public";
    const requestedTargetId = String(body.targetCommentId || "").trim();
    if (!conversationId || !text) {
      return NextResponse.json({ success: false, error: "Thiếu hội thoại hoặc nội dung trả lời." }, { status: 400 });
    }
    const prisma = getPrisma();
    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { channel: true, customer: true },
    });
    if (!conversation || !conversationId.startsWith("fb_comment_") || !conversation.channel?.externalId) {
      return NextResponse.json({ success: false, error: "Hội thoại bình luận không còn tồn tại hoặc không thuộc Page nào." }, { status: 400 });
    }
    const pageId = conversation.channel.externalId;
    const config = await getFbWebhookConfig();
    const page = (config.connectedPages || []).find((p: any) => p.pageId === pageId && p.pageAccessToken);
    const pageAccessToken = page?.pageAccessToken || (config.pageId === pageId ? config.pageAccessToken : "");
    if (!pageAccessToken) {
      return NextResponse.json({ success: false, error: "Page của hội thoại này chưa có token kết nối." }, { status: 400 });
    }
    const target = requestedTargetId
      ? await prisma.message.findFirst({
          where: { id: requestedTargetId, conversationId, senderType: "CUSTOMER" },
          select: { id: true, commentRootId: true, createdAt: true },
        })
      : await prisma.message.findFirst({
          where: { conversationId, senderType: "CUSTOMER" },
          orderBy: [{ createdAt: "desc" }, { seq: "desc" }],
          select: { id: true, commentRootId: true, createdAt: true },
        });
    if (!target) {
      return NextResponse.json({ success: false, error: "Không tìm thấy bình luận của khách trong hội thoại này để trả lời." }, { status: 400 });
    }
    if (mode === "private") {
      const ageMs = Date.now() - new Date(target.createdAt).getTime();
      if (ageMs > 7 * 24 * 60 * 60 * 1000) {
        return NextResponse.json({
          success: false,
          code: "PRIVATE_REPLY_EXPIRED",
          error: "Bình luận đã quá 7 ngày nên Meta không cho nhắn riêng từ bình luận nữa. Anh trả lời công khai hoặc chờ khách nhắn Messenger.",
        }, { status: 422 });
      }
      const already = await prisma.message.findFirst({
        where: { conversationId, id: { startsWith: "private_reply_" }, commentParentId: target.id },
        select: { id: true },
      });
      if (already) {
        return NextResponse.json({
          success: false,
          code: "PRIVATE_REPLY_ALREADY_SENT",
          error: "Bình luận này đã nhắn riêng một lần rồi. Meta chỉ cho một tin nhắn riêng cho mỗi bình luận; khách trả lời Messenger thì mới nhắn tiếp được.",
        }, { status: 409 });
      }
    }
    const result: any = mode === "private"
      ? await metaClient.privateReplyToComment(pageId, target.id, pageAccessToken, text)
      : await metaClient.replyToComment(target.id, pageAccessToken, text);
    const resultId = String(result?.message_id || result?.id || "");
    if (!resultId) throw new Error("Meta không trả về mã kết quả.");
    await appendSentCommentReply({
      conversationId,
      pageId,
      pageName: page?.pageName || conversation.channel.name || "Fanpage",
      targetCommentId: target.id,
      rootCommentId: target.commentRootId,
      resultId,
      text,
      mode,
    });
    return NextResponse.json({ success: true, mode, targetCommentId: target.id, resultId });
  } catch (error: any) {
    const uncertain = isMetaUncertainOutcome(error);
    return NextResponse.json({
      success: false,
      uncertain,
      code: error?.code || (uncertain ? "META_OUTCOME_UNKNOWN" : "COMMENT_REPLY_FAILED"),
      metaCode: error?.metaCode,
      metaSubcode: error?.metaSubcode,
      error: sanitizeMetaError(error) || "Meta từ chối trả lời bình luận.",
    }, { status: uncertain ? 502 : 422 });
  }
}
