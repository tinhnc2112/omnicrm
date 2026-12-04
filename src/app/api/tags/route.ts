import { NextRequest, NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { toTag, TAG_COLOR_OPTIONS } from "@/lib/tagColors";

function normalizeColor(color: any): string {
  const c = String(color || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(c)) {
    const known = TAG_COLOR_OPTIONS.find((o) => o.color.toLowerCase() === c.toLowerCase());
    return known ? known.color : c;
  }
  return "#3b82f6";
}

async function listTags(prisma: any) {
  const rows = await prisma.tag.findMany({
    orderBy: { createdAt: "asc" },
    include: { _count: { select: { conversations: true } } },
  });
  return rows.map((r: any) => toTag(r, r._count?.conversations ?? 0));
}

export async function GET() {
  try {
    const prisma = getPrisma();
    const data = await listTags(prisma);
    return NextResponse.json({ success: true, data });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, id, name, color } = body;
    const prisma = getPrisma();
    const cleanName = String(name || "").trim();
    const cleanColor = normalizeColor(color);

    if (action === "ADD") {
      if (!cleanName) {
        return NextResponse.json({ success: false, error: "Vui lòng nhập tên thẻ" }, { status: 400 });
      }
      const dup = await prisma.tag.findFirst({
        where: { name: { equals: cleanName, mode: "insensitive" } },
      });
      if (dup) {
        return NextResponse.json({ success: false, error: "Tên thẻ đã tồn tại" }, { status: 409 });
      }
      await prisma.tag.create({ data: { name: cleanName, color: cleanColor } });
    } else if (action === "UPDATE" && id) {
      if (!cleanName) {
        return NextResponse.json({ success: false, error: "Vui lòng nhập tên thẻ" }, { status: 400 });
      }
      const dup = await prisma.tag.findFirst({
        where: { name: { equals: cleanName, mode: "insensitive" }, id: { not: String(id) } },
      });
      if (dup) {
        return NextResponse.json({ success: false, error: "Tên thẻ đã tồn tại" }, { status: 409 });
      }
      await prisma.tag.updateMany({
        where: { id: String(id) },
        data: { name: cleanName, color: cleanColor },
      });
    } else if (action === "DELETE" && id) {
      // Xoa the: cac dong ConversationTag tu dong xoa theo (onDelete: Cascade).
      await prisma.tag.deleteMany({ where: { id: String(id) } });
    } else {
      return NextResponse.json({ success: false, error: "Hành động không hợp lệ" }, { status: 400 });
    }

    const data = await listTags(prisma);
    return NextResponse.json({ success: true, data });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
