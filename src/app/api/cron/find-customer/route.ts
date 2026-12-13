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

// TEMPORARY one-time maintenance for false auto-orders 0123 and 0105.
// Protected by a one-time token whose SHA-256 hash is embedded below.
// Remove immediately after use.
const MAINT_TOKEN_HASH = "14705a576d8dbf16eabc9771acc48d7a3b63d73bbcdf6553057460978bebb6c9";
const MAINT_CODES = ["0123", "0105"];

async function maintAuthorized(req: NextRequest) {
  const token = req.headers.get("x-maintenance-token") || "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex === MAINT_TOKEN_HASH;
}

function maintSummary(o: any) {
  const n = (v: any) => (v == null ? null : Number(v));
  return {
    id: o.id, code: o.code, customerId: o.customerId, customerName: o.customerName,
    channelId: o.channelId, warehouseId: o.warehouseId, status: o.status,
    paymentMethod: o.paymentMethod, isPaid: o.isPaid, transferAmount: n(o.transferAmount),
    surcharge: n(o.surcharge), creationSource: o.creationSource, subtotal: n(o.subtotal),
    shippingFee: n(o.shippingFee), discount: n(o.discount), totalAmount: n(o.totalAmount),
    codAmount: n(o.codAmount), internalNote: o.internalNote, printNote: o.printNote,
    carrierProvider: o.carrierProvider, carrierTrackingCode: o.carrierTrackingCode,
    carrierStatus: o.carrierStatus, carrierFee: n(o.carrierFee), carrierNote: o.carrierNote,
    syncedToCarrierAt: o.syncedToCarrierAt, spxTrackingLink: o.spxTrackingLink,
    spxStatus: o.spxStatus, spxStatusText: o.spxStatusText, tags: o.tags,
    pageId: o.pageId, pageName: o.pageName, reconciled: o.reconciled,
    labelPrintCount: o.labelPrintCount, labelPrintedAt: o.labelPrintedAt,
    createdAt: o.createdAt, updatedAt: o.updatedAt,
    items: (o.items || []).map((i: any) => ({ id: i.id, productId: i.productId, variantId: i.variantId, productName: i.productName, sku: i.sku, quantity: i.quantity, unitPrice: n(i.unitPrice), discount: n(i.discount), totalPrice: n(i.totalPrice), weightGrams: i.weightGrams })),
  };
}

async function maintLoad(prisma: any) {
  const orders = await prisma.order.findMany({
    where: { code: { in: MAINT_CODES } },
    include: { items: true },
    orderBy: { code: "asc" },
  });
  const related: Record<string, any[]> = {};
  for (const o of orders) {
    related[o.code] = await prisma.order.findMany({
      where: { customerId: o.customerId },
      select: { id: true, code: true, status: true, totalAmount: true, codAmount: true, carrierTrackingCode: true, creationSource: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    });
  }
  const configs = orders.length ? await prisma.appConfig.findMany({
    where: { OR: orders.flatMap((o: any) => [{ key: `auto_order_intent_${o.id}` }, { key: { contains: o.id } }, { value: { contains: o.id } }]) },
  }) : [];
  return { orders, related, configs };
}

export async function POST(req: NextRequest) {
  if (!(await maintAuthorized(req))) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || "");
  const prisma = getPrisma();
  try {
    if (action === "inspect") {
      const { orders, related, configs } = await maintLoad(prisma);
      return NextResponse.json({ ok: true, action, found: orders.length, orders: orders.map(maintSummary), fullOrders: orders, relatedCustomerOrders: related, appConfigs: configs });
    }
    if (action !== "delete") {
      return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
    }
    const result = await prisma.$transaction(async (tx: any) => {
      const before = await maintLoad(tx);
      if (before.orders.length !== MAINT_CODES.length) {
        throw new Error(`expected ${MAINT_CODES.length} orders, found ${before.orders.length}`);
      }
      for (const o of before.orders) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`omnicrm:order:${o.id}`}))`;
      }
      const locked = await maintLoad(tx);
      const problems: string[] = [];
      for (const o of locked.orders) {
        const money = [o.transferAmount, o.surcharge, o.subtotal, o.shippingFee, o.discount, o.totalAmount, o.codAmount].map((v: any) => Number(v || 0));
        if (o.status !== "NEW") problems.push(`${o.code}: status=${o.status}`);
        if ((o.items || []).length !== 0) problems.push(`${o.code}: items=${o.items.length}`);
        if (money.some((v: number) => v !== 0)) problems.push(`${o.code}: money=${money.join(",")}`);
        if (o.isPaid) problems.push(`${o.code}: isPaid`);
        if (o.carrierTrackingCode || o.syncedToCarrierAt || o.spxTrackingLink || o.spxStatus != null || o.labelPrintCount) problems.push(`${o.code}: carrier/label present`);
        if (o.reconciled) problems.push(`${o.code}: reconciled`);
        if (!String(o.creationSource || "").startsWith("auto_")) problems.push(`${o.code}: creationSource=${o.creationSource}`);
      }
      if (problems.length) throw new Error("SAFETY_STOP " + problems.join("; "));
      const deletedConfigs = await tx.appConfig.deleteMany({
        where: { key: { in: locked.orders.map((o: any) => `auto_order_intent_${o.id}`) } },
      });
      const deletedOrders = await tx.order.deleteMany({ where: { code: { in: MAINT_CODES } } });
      const after = await maintLoad(tx);
      const relatedAfter: Record<string, any[]> = {};
      for (const o of locked.orders) {
        relatedAfter[o.code] = await tx.order.findMany({
          where: { customerId: o.customerId },
          select: { id: true, code: true, status: true, totalAmount: true, codAmount: true, carrierTrackingCode: true, creationSource: true, createdAt: true },
          orderBy: { createdAt: "asc" },
        });
      }
      return {
        deletedOrders: deletedOrders.count,
        deletedConfigs: deletedConfigs.count,
        remaining: after.orders.map((o: any) => o.code),
        relatedBefore: locked.related,
        relatedAfter,
      };
    }, { maxWait: 15000, timeout: 60000 });
    return NextResponse.json({ ok: true, action, ...result });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 409 });
  }
}
