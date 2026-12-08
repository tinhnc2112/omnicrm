import { NextRequest, NextResponse } from "next/server";
import { validateUpload } from "@/lib/uploadValidation";
import {
  storeUploadedFile,
  UPLOAD_MAX_FILE_BYTES,
  UPLOAD_MAX_FILES,
  UPLOAD_MAX_TOTAL_BYTES,
} from "@/lib/uploadedFiles";

// Uploads are stored in Neon (uploaded_files), never on the filesystem:
// Vercel's FS is read-only/ephemeral and public/uploads was enumerable.
// Response shape is unchanged for the inbox UI ({success, files:[{url,
// name, size, type}]}); url now points at the token-gated download route.
export async function POST(req: NextRequest) {
  try {
    // Reject oversized bodies before parsing multipart when the client
    // declares a length (Next/Vercel also cap request bodies upstream).
    const declared = Number(req.headers.get("content-length") || 0);
    if (declared > UPLOAD_MAX_TOTAL_BYTES + 1024 * 1024) {
      return NextResponse.json(
        { success: false, error: "Tối đa 10 file, tổng dung lượng 30MB" },
        { status: 413 }
      );
    }
    const formData = await req.formData();
    const files = formData.getAll("files").filter((f): f is File => f instanceof File);

    if (files.length === 0) {
      return NextResponse.json({ success: false, error: "Không tìm thấy file tải lên" }, { status: 400 });
    }
    if (files.length > UPLOAD_MAX_FILES || files.reduce((sum, f) => sum + f.size, 0) > UPLOAD_MAX_TOTAL_BYTES) {
      return NextResponse.json({ success: false, error: "Tối đa 10 file, tổng dung lượng 30MB" }, { status: 413 });
    }

    // Validate everything before storing anything, so a bad file in a
    // batch does not leave earlier files behind.
    const prepared: Array<{ name: string; buffer: Buffer }> = [];
    for (const file of files) {
      if (file.size > UPLOAD_MAX_FILE_BYTES) {
        return NextResponse.json(
          { success: false, error: `File "${file.name}" vượt quá dung lượng tối đa cho phép (15MB).` },
          { status: 413 }
        );
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      if (buffer.length !== file.size || buffer.length > UPLOAD_MAX_FILE_BYTES) {
        return NextResponse.json({ success: false, error: "Kích thước file không hợp lệ" }, { status: 400 });
      }
      const validation = validateUpload(file.name, buffer);
      if (!validation.ok) {
        return NextResponse.json({ success: false, error: validation.error }, { status: 400 });
      }
      prepared.push({ name: file.name, buffer });
    }

    const uploadedFiles = [];
    for (const item of prepared) {
      uploadedFiles.push(await storeUploadedFile(item.name, item.buffer));
    }

    return NextResponse.json({ success: true, files: uploadedFiles });
  } catch (error) {
    console.error("Lỗi tải file lên:", error);
    return NextResponse.json({ success: false, error: "Lỗi tải file lên" }, { status: 500 });
  }
}
