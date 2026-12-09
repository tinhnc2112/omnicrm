import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/authToken";
import {
  createQuoteFollowUpCampaign,
  getQuoteFollowUpPreview,
  listQuoteFollowUpCampaigns,
  publicQuoteCandidate,
  type QuoteFollowUpFilters,
} from "@/lib/quoteFollowUp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function filtersFromSearch(req: NextRequest): QuoteFollowUpFilters {
  return {
    pageId: req.nextUrl.searchParams.get("pageId") || undefined,
    from: parseDate(req.nextUrl.searchParams.get("from")),
    to: parseDate(req.nextUrl.searchParams.get("to")),
  };
}

export async function GET(req: NextRequest) {
  try {
    const [preview, campaigns] = await Promise.all([
      getQuoteFollowUpPreview(filtersFromSearch(req)),
      listQuoteFollowUpCampaigns(20),
    ]);
    return NextResponse.json({
      success: true,
      ...preview,
      candidates: preview.candidates.map(publicQuoteCandidate),
      campaigns,
      metaNotice:
        "Chỉ gửi tin thường cho khách còn trong 24 giờ từ tin cuối của khách. Nhóm ngoài 24 giờ cần Marketing Messages/opt-in hoặc mẫu được Meta duyệt phù hợp; OmniCRM không dùng POST_PURCHASE_UPDATE cho chăm sóc bán hàng. Nếu pages_messaging chưa được duyệt hoặc ứng dụng chưa Live, Meta có thể chặn khách thường.",
      criteria:
        "Hội thoại Messenger (không gồm bình luận/Zalo) mà Trang đã gửi nội dung có cụm báo giá/bảng giá hoặc các mức tiền kèm ngữ cảnh sản phẩm/giá; loại khách đã mua sau báo giá, đang có đơn mở, đã giao thành công/đã thu tiền, bị chặn hoặc không còn PSID.",
    });
  } catch (error) {
    console.error("Lỗi tải danh sách chăm sóc báo giá:", error);
    return NextResponse.json(
      { success: false, error: "Không tải được danh sách khách đã nhận báo giá." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
    const campaign = await createQuoteFollowUpCampaign({
      message: typeof body.message === "string" ? body.message : "",
      conversationIds: Array.isArray(body.conversationIds)
        ? body.conversationIds.filter((id: unknown) => typeof id === "string")
        : [],
      confirmRecipientCount: Number(body.confirmRecipientCount),
      cooldownOverride: body.cooldownOverride === true,
      filters: {
        pageId: typeof body.pageId === "string" && body.pageId ? body.pageId : undefined,
        from: parseDate(typeof body.from === "string" ? body.from : null),
        to: parseDate(typeof body.to === "string" ? body.to : null),
      },
      createdBy: session?.email,
    });
    return NextResponse.json({ success: true, campaign });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Không tạo được chiến dịch.",
      },
      { status: 400 }
    );
  }
}
