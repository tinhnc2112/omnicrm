// Mau in van don SPX (nhan giao hang) — xem/sua trong phan Cai dat.
// GET: tra ve mau dang dung (ban sua neu co, khong thi ban mac dinh Pancake).
// POST { html }: luu ban sua vao data/spx_label_template.json.
// DELETE: xoa ban sua, tro ve mau mac dinh.
import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { SPX_LABEL_TEMPLATE_DEFAULT } from "@/lib/spxLabelTemplate";

const TEMPLATE_FILE = path.join(process.cwd(), "data", "spx_label_template.json");

async function loadSaved(): Promise<{ html: string; isDefault: boolean }> {
  try {
    const raw = await fs.readFile(TEMPLATE_FILE, "utf8");
    const j = JSON.parse(raw);
    if (typeof j.html === "string" && j.html.trim()) {
      return { html: j.html, isDefault: false };
    }
  } catch {
    // Chua co ban sua.
  }
  return { html: SPX_LABEL_TEMPLATE_DEFAULT, isDefault: true };
}

export async function GET() {
  const { html, isDefault } = await loadSaved();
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
    await fs.mkdir(path.join(process.cwd(), "data"), { recursive: true });
    await fs.writeFile(
      TEMPLATE_FILE,
      JSON.stringify({ html, updatedAt: new Date().toISOString() }, null, 2),
      "utf8"
    );
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json(
      { success: false, error: e?.message || "Không lưu được mẫu in." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  try {
    await fs.unlink(TEMPLATE_FILE).catch(() => {});
    return NextResponse.json({
      success: true,
      html: SPX_LABEL_TEMPLATE_DEFAULT,
      isDefault: true,
    });
  } catch (e: any) {
    return NextResponse.json(
      { success: false, error: e?.message || "Không khôi phục được mẫu mặc định." },
      { status: 500 }
    );
  }
}
