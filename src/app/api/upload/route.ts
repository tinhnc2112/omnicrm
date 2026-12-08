import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import crypto from "crypto";

const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15MB tối đa
const MAX_FILES = 10;
const MAX_TOTAL_SIZE = 30 * 1024 * 1024;

// Danh sách định dạng cho phép: Chặn tuyệt đối HTML, SVG, JS, PHP, EXE để ngăn chặn Stored XSS và RCE
const ALLOWED_EXTENSIONS = new Set([
  // Ảnh an toàn (không cho phép SVG vì có thể chứa script độc hại)
  ".jpg", ".jpeg", ".png", ".webp", ".gif",
  // Video
  ".mp4", ".mov", ".webm",
  // Âm thanh
  ".mp3", ".wav", ".m4a", ".ogg",
  // Tài liệu
  ".pdf", ".docx", ".xlsx", ".csv", ".txt",
]);

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const files = formData.getAll("files") as File[];

    if (!files || files.length === 0) {
      return NextResponse.json({ success: false, error: "Không tìm thấy file tải lên" }, { status: 400 });
    }
    if (files.length > MAX_FILES || files.reduce((sum, f) => sum + f.size, 0) > MAX_TOTAL_SIZE) {
      return NextResponse.json({ success: false, error: "Tối đa 10 file, tổng dung lượng 30MB" }, { status: 413 });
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
      // 1. Kiểm tra kích thước file
      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { success: false, error: `File "${file.name}" vượt quá dung lượng tối đa cho phép (15MB).` },
          { status: 400 }
        );
      }

      // 2. Kiểm tra phần mở rộng file (Extension Whitelist)
      const ext = path.extname(file.name).toLowerCase();
      if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
        return NextResponse.json(
          {
            success: false,
            error: `Định dạng file "${ext || file.name}" không được phép vì lý do an toàn. Chỉ chấp nhận ảnh (JPG, PNG, WEBP), video (MP4) và tài liệu (PDF, Word, Excel).`,
          },
          { status: 400 }
        );
      }

      // 3. Đổi tên file ngẫu nhiên an toàn (UUID) để tránh ghi đè và chống Directory Traversal
      const buffer = Buffer.from(await file.arrayBuffer());
      const startsWith = (...bytes: number[]) => bytes.every((b, i) => buffer[i] === b);
      const isJpeg = startsWith(0xff, 0xd8, 0xff);
      const isPng = startsWith(0x89, 0x50, 0x4e, 0x47);
      const isGif = buffer.subarray(0, 3).toString("ascii") === "GIF";
      const isWebp = buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
      const isPdf = buffer.subarray(0, 4).toString("ascii") === "%PDF";
      const isZip = startsWith(0x50, 0x4b, 0x03, 0x04);
      const magicOk =
        ([".jpg", ".jpeg"].includes(ext) && isJpeg) ||
        (ext === ".png" && isPng) ||
        (ext === ".gif" && isGif) ||
        (ext === ".webp" && isWebp) ||
        (ext === ".pdf" && isPdf) ||
        ([".docx", ".xlsx"].includes(ext) && isZip) ||
        [".mp4", ".mov", ".webm", ".mp3", ".wav", ".m4a", ".ogg", ".csv", ".txt"].includes(ext);
      if (!magicOk) {
        return NextResponse.json({ success: false, error: "Nội dung file không khớp định dạng" }, { status: 400 });
      }
      const randomId = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
      const filename = `${Date.now()}_${randomId}${ext}`;
      const filepath = path.join(uploadDir, filename);

      fs.writeFileSync(filepath, buffer);

      let fileType: "IMAGE" | "VIDEO" | "FILE" = "FILE";
      if (file.type.startsWith("image/") || [".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext)) {
        fileType = "IMAGE";
      } else if (file.type.startsWith("video/") || [".mp4", ".mov", ".webm"].includes(ext)) {
        fileType = "VIDEO";
      }

      // Tên file hiển thị an toàn
      const safeDisplayName = path.basename(file.name).slice(0, 100);

      uploadedFiles.push({
        url: `/uploads/${filename}`,
        name: safeDisplayName,
        size: file.size,
        type: fileType,
      });
    }

    return NextResponse.json({
      success: true,
      files: uploadedFiles,
    });
  } catch (error) {
    console.error("Lỗi tải file lên:", error);
    return NextResponse.json({ success: false, error: "Lỗi tải file lên" }, { status: 500 });
  }
}
