import { NextRequest, NextResponse } from "next/server";
import { getAllConnectedPages } from "@/lib/webhookConfig";
import { metaClient } from "@/lib/metaFacebookClient";

async function findPage(pageId?: string | null) {
  const pages = await getAllConnectedPages();
  return pages.find((p) => p.pageId === pageId) || pages.find((p) => p.isActive) || pages[0];
}

// POST /api/facebook/posts/[postId]/comments/[commentId] { action: 'hide' | 'unhide' | 'like', pageId? }
export async function POST(
  req: NextRequest,
  props: { params: Promise<{ postId: string; commentId: string }> }
) {
  const params = await props.params;
  try {
    const body = await req.json();
    const { action, pageId } = body;
    const page = await findPage(pageId);
    if (!page) {
      return NextResponse.json({ success: false, error: "Chưa kết nối Fanpage nào." }, { status: 400 });
    }
    if (action === "hide") {
      await metaClient.setCommentHidden(params.commentId, page.pageAccessToken, true);
    } else if (action === "unhide") {
      await metaClient.setCommentHidden(params.commentId, page.pageAccessToken, false);
    } else if (action === "like") {
      await metaClient.likeComment(params.commentId, page.pageAccessToken);
    } else {
      return NextResponse.json({ success: false, error: "Hành động không hợp lệ." }, { status: 400 });
    }
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Không thực hiện được thao tác", uncertain: Boolean(error.uncertain), code: error.code },
      { status: 500 }
    );
  }
}
