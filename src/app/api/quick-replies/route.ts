import { NextRequest, NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { toQuickReply } from "@/lib/mappers";
import { QuickReply } from "@/types";

export async function GET() {
  const prisma = getPrisma();
  const rows = await prisma.quickReply.findMany({ orderBy: { sortOrder: "asc" } });
  return NextResponse.json({ success: true, data: rows.map((r: any) => toQuickReply(r)) });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, reply, id, replies } = body;
    const prisma = getPrisma();

    if (action === "SAVE_ALL" && Array.isArray(replies)) {
      await prisma.$transaction(async (tx: any) => {
        await tx.quickReply.deleteMany({});
        for (let i = 0; i < replies.length; i++) {
          const r = replies[i];
          await tx.quickReply.create({
            data: {
              id: r.id || undefined,
              shortcut: String(r.shortcut || "").trim().toLowerCase().replace(/^\//, ""),
              content: String(r.content || "").trim(),
              topic: r.topic?.trim() || null,
              sortOrder: r.order ?? i,
            },
          });
        }
      });
      const rows = await prisma.quickReply.findMany({ orderBy: { sortOrder: "asc" } });
      return NextResponse.json({ success: true, data: rows.map((r: any) => toQuickReply(r)) });
    }

    if (action === "DELETE" && id) {
      await prisma.quickReply.deleteMany({ where: { id } });
      const rows = await prisma.quickReply.findMany({ orderBy: { sortOrder: "asc" } });
      return NextResponse.json({ success: true, data: rows.map((r: any) => toQuickReply(r)) });
    }

    if (action === "ADD" && reply) {
      const created = await prisma.quickReply.create({
        data: {
          id: reply.id || undefined,
          shortcut: String(reply.shortcut || "").trim().toLowerCase().replace(/^\//, ""),
          content: String(reply.content || "").trim(),
          topic: reply.topic?.trim() || null,
          sortOrder: reply.order ?? 0,
        },
      });
      const rows = await prisma.quickReply.findMany({ orderBy: { sortOrder: "asc" } });
      return NextResponse.json({ success: true, data: rows.map((r: any) => toQuickReply(r)) });
    }

    if (action === "UPDATE" && reply) {
      const updated = await prisma.quickReply.update({
        where: { id: reply.id },
        data: {
          shortcut: String(reply.shortcut || "").trim().toLowerCase().replace(/^\//, ""),
          content: String(reply.content || "").trim(),
          topic: reply.topic?.trim() || undefined,
        },
      });
      void updated;
      const rows = await prisma.quickReply.findMany({ orderBy: { sortOrder: "asc" } });
      return NextResponse.json({ success: true, data: rows.map((r: any) => toQuickReply(r)) });
    }

    return NextResponse.json({ success: false, error: "Hành động không hợp lệ" }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
