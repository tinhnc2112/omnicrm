import { NextRequest, NextResponse } from "next/server";
import { getAllConnectedPages } from "@/lib/webhookConfig";
import { metaClient } from "@/lib/metaFacebookClient";
import { setPostState } from "@/lib/postStates";

async function findPage(pageId?: string | null) {
  const pages = await getAllConnectedPages();
  return pages.find((p) => p.pageId === pageId) || pages.find((p) => p.isActive) || pages[0];
}

function compactPhoneSeparators(text: string) {
  return text.replace(/(?<=\d)[\s.\-](?=\d)/g, "");
}

function extractPhones(text?: string): string[] {
  if (!text) return [];
  const compact = compactPhoneSeparators(text);
  const found = compact.match(/(?:\+?84|0)(?:3|5|7|8|9)\d{8}/g) || [];
  return [...new Set(found.map((p) => (p.startsWith("+84") ? "0" + p.slice(3) : p.startsWith("84") ? "0" + p.slice(2) : p)))];
}

// POST /api/facebook/posts/[postId]/bulk { action, pageId }
// action: hide_all | hide_phones | download_phones | download_comments | count_phones
// Các thao tác đọc/ẩn bình luận cần quyền pages_read_user_content trên token;
// nếu token chưa có quyền, Meta trả lỗi và route trả lỗi đó về cho giao diện.
export async function POST(req: NextRequest, props: { params: Promise<{ postId: string }> }) {
  const params = await props.params;
  try {
    const body = await req.json();
    const { action, pageId } = body || {};
    const page = await findPage(pageId);
    if (!page) {
      return NextResponse.json({ success: false, error: "Chưa kết nối Fanpage nào." }, { status: 400 });
    }
    if (!["hide_all", "hide_phones", "download_phones", "download_comments", "count_phones"].includes(action)) {
      return NextResponse.json({ success: false, error: "Hành động không hợp lệ." }, { status: 400 });
    }

    const comments = await metaClient.getAllPostComments(params.postId, page.pageAccessToken, 500);

    if (action === "count_phones") {
      const phones = new Set<string>();
      for (const c of comments) {
        for (const phone of extractPhones(c.message)) phones.add(phone);
      }
      return NextResponse.json({ success: true, total: comments.length, phoneCount: phones.size });
    }

    if (action === "download_phones") {
      const rows: { phone: string; name: string; time: string; commentId: string }[] = [];
      const seen = new Set<string>();
      for (const c of comments) {
        for (const phone of extractPhones(c.message)) {
          if (seen.has(phone)) continue;
          seen.add(phone);
          rows.push({ phone, name: c.from?.name || "", time: c.created_time || "", commentId: c.id });
        }
      }
      return NextResponse.json({ success: true, total: comments.length, phones: rows });
    }

    if (action === "download_comments") {
      const rows = comments.map((c: any) => ({
        id: c.id,
        name: c.from?.name || "",
        time: c.created_time || "",
        message: c.message || "",
        hidden: !!c.is_hidden,
        like_count: c.like_count || 0,
      }));
      return NextResponse.json({ success: true, total: comments.length, comments: rows });
    }

    // hide_all / hide_phones
    const targets =
      action === "hide_all" ? comments : comments.filter((c: any) => extractPhones(c.message).length > 0);
    const MAX_HIDE = 200;
    const queue = targets.slice(0, MAX_HIDE);
    let hidden = 0;
    let failed = 0;
    for (const c of queue) {
      try {
        await metaClient.setCommentHidden(c.id, page.pageAccessToken, true);
        hidden += 1;
      } catch {
        failed += 1;
      }
    }
    if (hidden > 0) {
      await setPostState(params.postId, { commentsHiddenAt: new Date().toISOString() });
    }
    return NextResponse.json({
      success: true,
      total: comments.length,
      targets: targets.length,
      hidden,
      failed,
      capped: targets.length > MAX_HIDE,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Không thực hiện được thao tác", uncertain: Boolean(error.uncertain), code: error.code },
      { status: 500 }
    );
  }
}
