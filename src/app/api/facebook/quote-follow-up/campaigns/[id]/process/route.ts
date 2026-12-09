import { NextRequest, NextResponse } from "next/server";
import { processQuoteFollowUpCampaign } from "@/lib/quoteFollowUp";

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
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Không xử lý được hàng đợi.",
      },
      { status: 400 }
    );
  }
}
