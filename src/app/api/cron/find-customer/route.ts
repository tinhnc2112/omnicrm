import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cronAuth";
import { getPrisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/find-customer?name=...
 *
 * Read-only diagnostic: find a customer by (partial) name and show their
 * conversations + recent messages with timestamps, to diagnose why a
 * customer's messages require a manual sync to appear.
 *
 * Returns, per matching customer: id, name, conversations (id, channelId,
 * lastMessageAt, updatedAt, unreadCount, hasPhone, hasOrder) and, per
 * conversation, the latest messages (senderType, createdAt, content
 * preview, externalMsgId). No phone numbers are returned.
 *
 * Auth: same CRON_SECRET / Vercel-Cron pattern as the other cron endpoints.
 * Read-only: no orders created, no messages sent.
 */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  try {
    const name = (req.nextUrl.searchParams.get("name") || "").trim();
    if (!name) {
      return NextResponse.json({ ok: false, error: "missing name" }, { status: 400 });
    }
    const prisma = getPrisma();
    const customers = await prisma.customer.findMany({
      where: { name: { contains: name, mode: "insensitive" } },
      select: { id: true, name: true, fbUserPsid: true },
      take: 10,
    });
    const out: any[] = [];
    for (const c of customers) {
      const convs = await prisma.conversation.findMany({
        where: { customerId: c.id },
        select: {
          id: true,
          channelId: true,
          lastMessageAt: true,
          updatedAt: true,
          unreadCount: true,
          hasPhone: true,
          hasOrder: true,
        },
        orderBy: { lastMessageAt: "desc" },
        take: 5,
      });
      const convOut: any[] = [];
      for (const conv of convs) {
        const msgs = await prisma.message.findMany({
          where: { conversationId: conv.id },
          select: {
            id: true,
            senderType: true,
            content: true,
            createdAt: true,
            externalMsgId: true,
          },
          orderBy: { createdAt: "desc" },
          take: 10,
        });
        convOut.push({
          id: conv.id,
          channelId: conv.channelId,
          lastMessageAt: conv.lastMessageAt ? new Date(conv.lastMessageAt).toISOString() : null,
          updatedAt: conv.updatedAt ? new Date(conv.updatedAt).toISOString() : null,
          unreadCount: conv.unreadCount,
          hasPhone: conv.hasPhone,
          hasOrder: conv.hasOrder,
          messages: msgs.map((m: any) => ({
            senderType: m.senderType,
            createdAt: new Date(m.createdAt).toISOString(),
            contentPreview: (m.content || "").slice(0, 80),
            externalMsgId: m.externalMsgId,
          })),
        });
      }
      out.push({ id: c.id, name: c.name, fbUserPsid: c.fbUserPsid, conversations: convOut });
    }
    return NextResponse.json({ ok: true, customers: out });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}
