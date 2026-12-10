import { NextRequest, NextResponse } from "next/server";
import { stopQuoteFollowUpCampaign } from "@/lib/quoteFollowUp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const campaign = await stopQuoteFollowUpCampaign(id);
    return NextResponse.json({ success: true, campaign });
  } catch (error) {
    console.error("Lỗi chiến dịch chăm sóc báo giá:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Không dừng được chiến dịch.",
      },
      { status: 500 }
    );
  }
}
