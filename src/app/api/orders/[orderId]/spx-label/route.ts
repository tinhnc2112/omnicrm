// In nhan van don SPX theo mau Pancake (xem src/lib/spxLabelTemplate.ts).
// GET: tra ve HTML nhan da dien du lieu that. Chi doc dung don nay +
// san pham cua cac mon trong don (spxLabelService), khong quet toan
// bang don/san pham nhu truoc. Khong tao/huy don SPX.
// POST { action: "record-print" }: tang so lan in cua don (goi sau khi in).
// In nhieu don: POST /api/orders/spx-labels { orderIds } (1 lan doc DB).
import { NextRequest, NextResponse } from "next/server";
import {
  buildSpxLabels,
  normalizeSpxLabelSenderAddressMode,
  recordPrintCounts,
} from "@/lib/spxLabelService";

export async function GET(req: NextRequest, props: { params: Promise<{ orderId: string }> }) {
  const params = await props.params;
  try {
    const [result] = await buildSpxLabels(
      [params.orderId],
      normalizeSpxLabelSenderAddressMode(
        req.nextUrl.searchParams.get("senderAddressMode")
      )
    );
    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error || "Không tạo được nhãn vận đơn." },
        { status: result.status || 500 }
      );
    }
    return NextResponse.json({
      success: true,
      senderAddressMode: result.senderAddressMode,
      senderAddress: result.senderAddress,
      html: result.html,
      trackingCode: result.trackingCode,
      sortCode: result.sortCode,
      printCount: result.printCount,
    });
  } catch (e: any) {
    return NextResponse.json(
      { success: false, error: e?.message || "Không tạo được nhãn vận đơn." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest, props: { params: Promise<{ orderId: string }> }) {
  const params = await props.params;
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.action !== "record-print") {
      return NextResponse.json(
        { success: false, error: "Thao tác không hỗ trợ." },
        { status: 400 }
      );
    }
    const orderId = params.orderId;
    if (!orderId || orderId === "sample") {
      return NextResponse.json({ success: true, printCount: 1 });
    }
    const counts = await recordPrintCounts([orderId]);
    if (counts[orderId] === undefined) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Đơn đã hủy/hoàn hoặc không tìm thấy nên không ghi được lần in nhãn.",
        },
        { status: 409 }
      );
    }
    return NextResponse.json({ success: true, printCount: counts[orderId] });
  } catch (e: any) {
    return NextResponse.json(
      { success: false, error: e?.message || "Không lưu được số lần in." },
      { status: 500 }
    );
  }
}
