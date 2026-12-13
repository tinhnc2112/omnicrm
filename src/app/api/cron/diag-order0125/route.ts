import { NextRequest, NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { getFbWebhookConfig } from "@/lib/webhookConfig";
import { metaClient } from "@/lib/metaFacebookClient";
import { mergeRawConversation } from "@/lib/realConversationsStore";

export const dynamic = "force-dynamic";

// Temporary one-time diagnostic for order 0125 missing message.
// Protected by a one-time token whose SHA-256 hash is embedded below.
// Remove this route after use.
const MAINT_TOKEN_HASH =
  "7dab0fa6b394e6b86a04e09601a6762d22413efe1ce008eec5509341d74dd302";

async function authorized(req: NextRequest) {
  const token = req.headers.get("x-maint-token") || "";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token)
  );
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return hex === MAINT_TOKEN_HASH;
}

export async function GET(req: NextRequest) {
  if (!(await authorized(req))) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  try {
    const prisma = getPrisma();
    const code = req.nextUrl.searchParams.get("code") || "0125";
    const order = await prisma.order.findFirst({
      where: { code: { contains: code } },
      select: {
        id: true, code: true, status: true, customerId: true,
        customerName: true, channelId: true, createdAt: true,
        creationSource: true,
      },
      orderBy: { createdAt: "desc" },
    });
    if (!order) return NextResponse.json({ ok: false, error: "order-not-found" });
    const customer = await prisma.customer.findUnique({
      where: { id: order.customerId },
      select: { id: true, name: true, fbUserPsid: true },
    });
    const convs = await prisma.conversation.findMany({
      where: { customerId: order.customerId },
      select: {
        id: true, channelId: true, snippet: true, lastMessageAt: true,
        unreadCount: true, hasPhone: true, hasOrder: true,
      },
      orderBy: { lastMessageAt: "desc" },
      take: 5,
    });
    const convOut: any[] = [];
    for (const conv of convs) {
      const msgs = await prisma.message.findMany({
        where: { conversationId: conv.id },
        select: { id: true, senderType: true, content: true, createdAt: true },
        orderBy: { createdAt: "asc" },
        take: 300,
      });
      convOut.push({
        ...conv,
        lastMessageAt: conv.lastMessageAt?.toISOString() || null,
        dbMessageCount: msgs.length,
        dbMessages: msgs.map((m: any) => ({
          id: m.id,
          senderType: m.senderType,
          createdAt: new Date(m.createdAt).toISOString(),
          content: (m.content || "").slice(0, 100),
        })),
      });
    }

    // Graph: find the thread for this customer on each connected Page and
    // read up to 100 latest messages to compare with DB.
    const config = await getFbWebhookConfig();
    const pages = (config.connectedPages || []).filter(
      (p: any) => p.isActive && p.pageAccessToken && p.pageId
    );
    const graphOut: any[] = [];
    const dbIds = new Set(
      convOut.flatMap((c) => c.dbMessages.map((m: any) => m.id))
    );
    for (const page of pages) {
      try {
        const raw: any = await (metaClient as any).getConversationByUserId(
          page.pageId,
          page.pageAccessToken,
          customer?.fbUserPsid,
          100
        );
        const gmsgs = raw?.messages?.data || [];
        if (req.nextUrl.searchParams.get("action") === "backfill" && raw) {
          await mergeRawConversation(
            prisma,
            { pageId: page.pageId, pageName: page.pageName, pageAccessToken: page.pageAccessToken },
            raw
          );
        }
        graphOut.push({
          pageId: page.pageId,
          threadId: raw?.id || null,
          updatedTime: raw?.updated_time || null,
          graphMessageCount: gmsgs.length,
          missingInDb: gmsgs
            .filter((m: any) => !dbIds.has(m.id))
            .map((m: any) => ({
              id: m.id,
              fromPage: m.from?.id === page.pageId,
              createdTime: m.created_time,
              content: (m.message || "").slice(0, 100),
            })),
          graphMessages: gmsgs.map((m: any) => ({
            id: m.id,
            fromPage: m.from?.id === page.pageId,
            createdTime: m.created_time,
            content: (m.message || "").slice(0, 100),
          })),
        });
      } catch (e: any) {
        graphOut.push({ pageId: page.pageId, error: String(e?.message || e).slice(0, 200) });
      }
    }

    return NextResponse.json({
      ok: true,
      order: { ...order, createdAt: order.createdAt.toISOString() },
      customer: { id: customer?.id, name: customer?.name, hasPsid: Boolean(customer?.fbUserPsid) },
      conversations: convOut,
      graph: graphOut,
    });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: String(e?.message || e).slice(0, 300) },
      { status: 500 }
    );
  }
}
