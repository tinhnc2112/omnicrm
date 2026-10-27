import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const files = formData.getAll("files") as File[];

    if (!files || files.length === 0) {
      return NextResponse.json({ success: false, error: "Không tìm thấy file tải lên" }, { status: 400 });
    }

    const uploadDir = path.join(process.cwd(), "public", "uploads");
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    const uploadedFiles: Array<{
      url: string;
      name: string;
      size: number;
      type: "IMAGE" | "VIDEO" | "FILE" | "STICKER";
    }> = [];

    for (const file of files) {
      const buffer = Buffer.from(await file.arrayBuffer());
      const ext = path.extname(file.name) || ".png";
      const timestamp = Date.now();
      const safeBaseName = path
        .basename(file.name, ext)
        .replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1EA0-\u1EF9]/g, "_")
        .slice(0, 30);
      const filename = `${timestamp}_${safeBaseName}${ext}`;
      const filepath = path.join(uploadDir, filename);

      fs.writeFileSync(filepath, buffer);

      let fileType: "IMAGE" | "VIDEO" | "FILE" = "FILE";
      if (file.type.startsWith("image/")) {
        fileType = "IMAGE";
      } else if (file.type.startsWith("video/")) {
        fileType = "VIDEO";
      }

      uploadedFiles.push({
        url: `/uploads/${filename}`,
        name: file.name,
        size: file.size,
        type: fileType,
      });
    }

    return NextResponse.json({
      success: true,
      files: uploadedFiles,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Lỗi tải file lên" },
      { status: 500 }
    );
  }
}
