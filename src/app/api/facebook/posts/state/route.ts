import { NextRequest, NextResponse } from "next/server";
import { getPostStates, setPostState } from "@/lib/postStates";

// GET /api/facebook/posts/state — toàn bộ trạng thái bài viết (chủ đề, bỏ qua...).
export async function GET() {
  try {
    return NextResponse.json({ success: true, data: await getPostStates() });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message || "Không đọc được trạng thái bài viết" }, { status: 500 });
  }
}

// POST /api/facebook/posts/state { postId, topic?, ignored?, commentsHiddenAt? }
// topic: "" = gỡ chủ đề. ignored: true = bỏ qua bình luận, false = bỏ dấu.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { postId, topic, ignored, commentsHiddenAt } = body || {};
    if (!postId || typeof postId !== "string") {
      return NextResponse.json({ success: false, error: "Thiếu postId." }, { status: 400 });
    }
    const patch: Record<string, unknown> = {};
    if (typeof topic === "string") patch.topic = topic;
    if (typeof ignored === "boolean") patch.ignored = ignored;
    if (typeof commentsHiddenAt === "string") patch.commentsHiddenAt = commentsHiddenAt;
    const state = await setPostState(postId, patch);
    return NextResponse.json({ success: true, data: state });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message || "Không lưu được trạng thái bài viết" }, { status: 500 });
  }
}
