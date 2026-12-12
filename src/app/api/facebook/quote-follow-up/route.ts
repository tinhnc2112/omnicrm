import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/authToken";
import {
  createQuoteFollowUpCampaign,
  getQuoteFollowUpPreview,
  listQuoteFollowUpCampaigns,
  publicQuoteCandidate,
  QuoteFollowUpUserError,
  type QuoteFollowUpFilters,
} from "@/lib/quoteFollowUp";
import type { QuoteCandidateStatus } from "@/lib/quoteFollowUpLogic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const CANDIDATE_STATUSES = new Set(["ELIGIBLE_24H", "OUTSIDE_24H", "COOLDOWN", "EXCLUDED"]);

function filtersFromSearch(req: NextRequest): QuoteFollowUpFilters {
  const params = req.nextUrl.searchParams;
  const status = params.get("status") || "";
  const limit = Number(params.get("limit"));
  const offset = Number(params.get("offset"));
  return {
    pageId: params.get("pageId") || undefined,
    from: parseDate(params.get("from")),
    to: parseDate(params.get("to")),
    // Clamped again in paginateQuoteCandidates.
    limit: Number.isFinite(limit) && limit > 0 ? Math.min(1000, Math.floor(limit)) : 200,
    offset: Number.isFinite(offset) && offset > 0 ? Math.floor(offset) : 0,
    status: CANDIDATE_STATUSES.has(status)
      ? (status as QuoteCandidateStatus)
      : undefined,
    query: (params.get("q") || "").slice(0, 100) || undefined,
  };
}

function hasInvalidDate(req: NextRequest): boolean {
  for (const key of ["from", "to"]) {
    const value = req.nextUrl.searchParams.get(key);
    if (value && Number.isNaN(new Date(value).getTime())) return true;
  }
  return false;
}

export async function GET(req: NextRequest) {
  if (hasInvalidDate(req)) {
    return NextResponse.json(
      { success: false, error: "Khoảng thời gian không hợp lệ." },
      { status: 400 }
    );
  }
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
        "Chỉ gửi tin thường cho khách còn trong 24 giờ từ tin cuối của khách. Nhóm ngoài 24 giờ cần Marketing Messages/opt-in hoặc mẫu được Meta duyệt phù hợp; OmniCRM không dùng Human Agent cho chăm sóc bán hàng hàng loạt. Nếu pages_messaging chưa được duyệt hoặc ứng dụng chưa Live, Meta có thể chặn khách thường.",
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
    if (error instanceof QuoteFollowUpUserError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    console.error("Lỗi tạo chiến dịch chăm sóc báo giá:", error);
    return NextResponse.json(
      { success: false, error: "Không tạo được chiến dịch." },
      { status: 500 }
    );
  }
}
