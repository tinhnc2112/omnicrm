import { NextRequest, NextResponse, after } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { hashAccessToken } from "@/lib/uploadedFiles";
import { parseRange, safeDisplayName } from "@/lib/uploadValidation";
import { timingSafeEqualText } from "@/lib/securityUtils";

// Token-gated download for Neon-stored uploads. This is the URL Meta
// fetches for Messenger attachments, so it cannot require the browser
// session cookie; middleware lets GET /api/upload/<id> through and this
// route checks the random expiring token (only its hash is stored).
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const token = req.nextUrl.searchParams.get("token") || "";
  if (!/^[0-9a-f-]{36}$/i.test(id) || token.length < 32 || token.length > 128) {
    return NextResponse.json({ success: false, error: "Không tìm thấy file" }, { status: 404 });
  }
  const row = await getPrisma().uploadedFile.findUnique({ where: { id } });
  if (
    !row ||
    !timingSafeEqualText(row.accessTokenHash, hashAccessToken(token)) ||
    row.expiresAt.getTime() <= Date.now()
  ) {
    return NextResponse.json({ success: false, error: "Không tìm thấy file" }, { status: 404 });
  }

  after(() =>
    getPrisma()
      .uploadedFile.update({ where: { id }, data: { lastAccessedAt: new Date() } })
      .catch(() => {})
  );

  const data = Buffer.from(row.data);
  const range = parseRange(req.headers.get("range"), data.length);
  if (range === "unsatisfiable") {
    return new NextResponse(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${data.length}` },
    });
  }
  const start = range ? range.start : 0;
  const end = range ? range.end : data.length - 1;
  const body = data.subarray(start, end + 1);
  const inline =
    row.contentType.startsWith("image/") ||
    row.contentType.startsWith("video/") ||
    row.contentType.startsWith("audio/") ||
    row.contentType === "application/pdf";
  const name = safeDisplayName(row.originalName);
  const asciiName = name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  const headers: Record<string, string> = {
    "Content-Type": row.contentType,
    "Content-Length": String(body.length),
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
    "Accept-Ranges": "bytes",
  };
  if (range) headers["Content-Range"] = `bytes ${start}-${end}/${data.length}`;
  return new NextResponse(new Uint8Array(body), {
    status: range ? 206 : 200,
    headers,
  });
}
