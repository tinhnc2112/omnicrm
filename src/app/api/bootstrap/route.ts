import { NextResponse } from "next/server";
import { getChannels, getProducts, getWarehouses } from "@/lib/dataStorage";
import { toQuickReply } from "@/lib/mappers";
import { getPrisma } from "@/lib/prisma";
import { toTag } from "@/lib/tagColors";

// One authenticated request for small master data. This replaces five
// browser requests (channels/warehouses/products/tags/quick replies)
// that each paid middleware + HTTP overhead and competed for the Neon
// pool during initial load. Conversations/orders stay separate because
// they are page-scoped and much larger.
export async function GET() {
  try {
    const prisma = getPrisma();
    const [channels, warehouses, products, tagRows, quickReplyRows] =
      await Promise.all([
        getChannels(),
        getWarehouses(),
        getProducts(),
        prisma.tag.findMany({
          orderBy: { createdAt: "asc" },
          include: { _count: { select: { conversations: true } } },
        }),
        prisma.quickReply.findMany({ orderBy: { sortOrder: "asc" } }),
      ]);
    return NextResponse.json({
      success: true,
      data: {
        channels,
        warehouses,
        products,
        tags: tagRows.map((row) =>
          toTag(row, row._count?.conversations ?? 0)
        ),
        quickReplies: quickReplyRows.map((row) => toQuickReply(row)),
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error ? error.message : "Không tải được dữ liệu khởi tạo",
      },
      { status: 500 }
    );
  }
}
