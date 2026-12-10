import { NextRequest, NextResponse } from "next/server";
import { getAllConnectedPages } from "@/lib/webhookConfig";
import { metaClient } from "@/lib/metaFacebookClient";

async function findPage(pageId?: string | null) {
  const pages = await getAllConnectedPages();
  return pages.find((p) => p.pageId === pageId) || pages.find((p) => p.isActive) || pages[0];
}

// GET /api/facebook/posts/[postId]/comments?pageId=... — bình luận của một bài viết.
export async function GET(req: NextRequest, props: { params: Promise<{ postId: string }> }) {
  const params = await props.params;
  try {
    const { searchParams } = new URL(req.url);
    const page = await findPage(searchParams.get("pageId"));
    if (!page) {
      return NextResponse.json({ success: false, error: "Chưa kết nối Fanpage nào." }, { status: 400 });
    }
    const comments = await metaClient.getPostComments(params.postId, page.pageAccessToken, 50);
    return NextResponse.json({ success: true, data: comments });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Không đọc được bình luận từ Facebook" },
      { status: 500 }
    );
  }
}

// POST /api/facebook/posts/[postId]/comments { message, parentCommentId?, pageId? }
// Có parentCommentId thì trả lời bình luận đó, không thì bình luận lên bài viết.
export async function POST(req: NextRequest, props: { params: Promise<{ postId: string }> }) {
  const params = await props.params;
  try {
    const body = await req.json();
    const { message, parentCommentId, pageId } = body;
    if (!message || !String(message).trim()) {
      return NextResponse.json({ success: false, error: "Chưa nhập nội dung bình luận." }, { status: 400 });
    }
    const page = await findPage(pageId);
    if (!page) {
      return NextResponse.json({ success: false, error: "Chưa kết nối Fanpage nào." }, { status: 400 });
    }
    const result = parentCommentId
      ? await metaClient.replyToComment(parentCommentId, page.pageAccessToken, message)
      : await metaClient.commentOnPost(params.postId, page.pageAccessToken, message);
    return NextResponse.json({ success: true, data: result });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Không gửi được bình luận", uncertain: Boolean(error.uncertain), code: error.code },
      { status: 500 }
    );
  }
}
