// Nhan van don SPX hang loat.
// POST { orderIds: string[] } -> { success, data: [{ orderId, success,
//   html?, trackingCode?, sortCode?, printCount?, error? }] } theo dung
//   thu tu dau vao. 1 query don + 1 query san pham cho ca lo thay cho
//   N lan GET /api/orders/[id]/spx-label (moi lan quet toan bang).
// POST { action: "record-print", orderIds } -> tang so lan in moi don
//   1 lan, ghi 1 lan; tra { success, printCounts: { [orderId]: n } }.
import { NextRequest, NextResponse } from "next/server";
import {
  buildSpxLabels,
  normalizeSpxLabelSenderAddressMode,
  recordPrintCounts,
} from "@/lib/spxLabelService";

const MAX_LABELS = 100;

function parseOrderIds(body: any): string[] | null {
  if (!Array.isArray(body?.orderIds)) return null;
  const ids = body.orderIds.filter(
    (id: unknown): id is string => typeof id === "string" && id.length > 0
  );
  return ids.length > 0 && ids.length <= MAX_LABELS ? ids : null;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const orderIds = parseOrderIds(body);
    if (!orderIds) {
      return NextResponse.json(
        { success: false, error: `Cần danh sách orderIds (1-${MAX_LABELS} đơn).` },
        { status: 400 }
      );
    }
    if (body?.action === "record-print") {
      const printCounts = await recordPrintCounts(orderIds);
      const notRecordedOrderIds = orderIds.filter(
        (id) => id !== "sample" && printCounts[id] === undefined
      );
      return NextResponse.json({ success: true, printCounts, notRecordedOrderIds });
    }
    if (body?.action !== undefined) {
      return NextResponse.json(
        { success: false, error: "Thao tác không hỗ trợ." },
        { status: 400 }
      );
    }
    const data = await buildSpxLabels(
      orderIds,
      normalizeSpxLabelSenderAddressMode(body?.senderAddressMode)
    );
    return NextResponse.json({
      success: true,
      data: data.map(({ status: _status, ...rest }) => rest),
    });
  } catch (e: any) {
    return NextResponse.json(
      { success: false, error: e?.message || "Không tạo được nhãn vận đơn." },
      { status: 500 }
    );
  }
}
