import { NextRequest, NextResponse } from "next/server";
import { getAllConnectedPages } from "@/lib/webhookConfig";
import { metaClient } from "@/lib/metaFacebookClient";

// GET /api/facebook/posts?pageId=... — danh sách bài viết mới nhất của Fanpage.
// Token lấy server-side từ cấu hình trang đã kết nối, KHÔNG bao giờ trả token ra ngoài.
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const pageId = searchParams.get("pageId") || "";
    const pages = await getAllConnectedPages();
    const page = pages.find((p) => p.pageId === pageId) || pages.find((p) => p.isActive) || pages[0];

    if (!page) {
      return NextResponse.json(
        { success: false, error: "Chưa kết nối Fanpage nào. Vào Cài đặt để kết nối Fanpage trước." },
        { status: 400 }
      );
    }

    const posts = await metaClient.getPagePosts(page.pageId, page.pageAccessToken, 50);
    return NextResponse.json({ success: true, pageId: page.pageId, pageName: page.pageName, data: posts });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Không đọc được bài viết từ Facebook" },
      { status: 500 }
    );
  }
}
