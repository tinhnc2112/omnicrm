import { NextRequest, NextResponse } from "next/server";
import {
  processQuoteFollowUpCampaign,
  QuoteFollowUpUserError,
} from "@/lib/quoteFollowUp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const campaign = await processQuoteFollowUpCampaign(
      id,
      Number(body.batchSize) || 5
    );
    return NextResponse.json({ success: true, campaign });
  } catch (error) {
    if (error instanceof QuoteFollowUpUserError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 404 });
    }
    console.error("Lỗi chiến dịch chăm sóc báo giá:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Không xử lý được hàng đợi.",
      },
      { status: 500 }
    );
  }
}
