// Mẫu in vận đơn SPX — xem/sửa trong phần Cài đặt.
// Lưu bền trong Neon AppConfig (spxLabelStorage), không ghi file data/
// nữa (filesystem Vercel chỉ đọc). Mẫu được sanitize trước khi lưu.
import { NextRequest, NextResponse } from "next/server";
import { SPX_LABEL_TEMPLATE_DEFAULT } from "@/lib/spxLabelTemplate";
import { MAX_LABEL_TEMPLATE_BYTES } from "@/lib/labelSanitize";
import {
  loadSpxLabelTemplate,
  resetSpxLabelTemplate,
  saveSpxLabelTemplate,
} from "@/lib/spxLabelStorage";

export async function GET() {
  const { html, isDefault } = await loadSpxLabelTemplate();
  return NextResponse.json({ success: true, html, isDefault });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const html = typeof body?.html === "string" ? body.html : "";
    if (!html.trim()) {
      return NextResponse.json(
        { success: false, error: "Mẫu in đang trống, chưa lưu." },
        { status: 400 }
      );
    }
    if (Buffer.byteLength(html, "utf8") > MAX_LABEL_TEMPLATE_BYTES) {
      return NextResponse.json(
        { success: false, error: "Mẫu in quá lớn (tối đa 100KB)." },
        { status: 413 }
      );
    }
    if (!html.includes("{TRACKING_BARCODE}") || !html.includes("{TRACKING_QR}")) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Mẫu thiếu {TRACKING_BARCODE} hoặc {TRACKING_QR} nên nhãn in ra sẽ không có mã vạch/mã QR. Kiểm tra lại rồi lưu.",
        },
        { status: 400 }
      );
    }
    const saved = await saveSpxLabelTemplate(html);
    return NextResponse.json({ success: true, html: saved, isDefault: false });
  } catch (e) {
    return NextResponse.json(
      { success: false, error: e instanceof Error ? e.message : "Không lưu được mẫu in." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  try {
    await resetSpxLabelTemplate();
    return NextResponse.json({
      success: true,
      html: SPX_LABEL_TEMPLATE_DEFAULT,
      isDefault: true,
    });
  } catch (e) {
    return NextResponse.json(
      { success: false, error: e instanceof Error ? e.message : "Không khôi phục được mẫu mặc định." },
      { status: 500 }
    );
  }
}
