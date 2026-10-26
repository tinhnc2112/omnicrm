import { NextRequest, NextResponse } from "next/server";
import { metaClient } from "@/lib/metaFacebookClient";

export async function POST(req: NextRequest) {
  try {
    const { pageAccessToken, recipientPsid, text } = await req.json();

    if (!pageAccessToken || !recipientPsid || !text) {
      return NextResponse.json(
        { error: "Vui lòng cung cấp đầy đủ Page Access Token, recipientPsid và nội dung tin nhắn" },
        { status: 400 }
      );
    }

    const result = await metaClient.sendMessage(pageAccessToken, recipientPsid, text);
    return NextResponse.json({ success: true, data: result });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
