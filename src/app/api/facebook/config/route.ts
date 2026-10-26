import { NextRequest, NextResponse } from "next/server";
import { getFbWebhookConfig, saveFbWebhookConfig } from "@/lib/webhookConfig";

export async function GET(req: NextRequest) {
  const config = getFbWebhookConfig();
  const domain = config.publicDomain || req.nextUrl.origin;
  const webhookUrl = `${domain}/api/webhooks/facebook`;

  return NextResponse.json({
    verifyToken: config.verifyToken,
    publicDomain: config.publicDomain,
    webhookUrl,
  });
}

export async function POST(req: NextRequest) {
  try {
    const { verifyToken, publicDomain } = await req.json();

    const updated = saveFbWebhookConfig({
      verifyToken: verifyToken ? verifyToken.trim() : undefined,
      publicDomain: publicDomain ? publicDomain.trim() : undefined,
    });

    const domain = updated.publicDomain || req.nextUrl.origin;
    const webhookUrl = `${domain}/api/webhooks/facebook`;

    return NextResponse.json({
      success: true,
      config: {
        ...updated,
        webhookUrl,
      },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
