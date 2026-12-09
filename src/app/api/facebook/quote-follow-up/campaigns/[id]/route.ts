import { NextRequest, NextResponse } from "next/server";
import { getQuoteFollowUpCampaign } from "@/lib/quoteFollowUp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const campaign = await getQuoteFollowUpCampaign(id);
  if (!campaign) {
    return NextResponse.json(
      { success: false, error: "Không tìm thấy chiến dịch." },
      { status: 404 }
    );
  }
  return NextResponse.json({ success: true, campaign });
}
