import { NextRequest, NextResponse } from "next/server";
import { resumeQuoteFollowUpCampaign } from "@/lib/quoteFollowUp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const campaign = await resumeQuoteFollowUpCampaign(id);
    return NextResponse.json({ success: true, campaign });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Không tiếp tục được chiến dịch.",
      },
      { status: 400 }
    );
  }
}
