import { NextRequest, NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { groupInventoryItems } from "@/lib/orderApi";

// ROUTE TAM THOI: xoa don thu landi 0149 + hoan ton kho + xoa khach
// thu, roi go route nay khoi code ngay sau khi chay.
const TOKEN = "4d4d2b442ecb91d856fd035c0127d735e908e03e02d560e3";

export async function POST(req: NextRequest) {
  if (req.headers.get("x-cleanup-token") !== TOKEN) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const prisma = getPrisma();
  const result = await prisma.$transaction(async (tx: any) => {
    const order = await tx.order.findUnique({
      where: { code: "0149" },
      include: { items: true, customer: true },
    });
    if (!order) return { found: false };
    if (order.creationSource !== "landi" || order.customerPhone !== "0901234567") {
      throw new Error("order mismatch, refuse delete");
    }
    const snapshot = {
      code: order.code, status: order.status, creationSource: order.creationSource,
      customerName: order.customerName, customerPhone: order.customerPhone,
      fullAddress: order.fullAddress, subtotal: Number(order.subtotal),
      discount: Number(order.discount), shippingFee: Number(order.shippingFee),
      totalAmount: Number(order.totalAmount), codAmount: Number(order.codAmount),
      internalNote: order.internalNote, printNote: order.printNote,
      tags: order.tags, pageName: order.pageName,
      items: order.items.map((it: any) => ({
        productName: it.productName, sku: it.sku, quantity: it.quantity,
        unitPrice: Number(it.unitPrice), weightGrams: it.weightGrams,
      })),
    };
    // Hoan ton kho nhu DELETE /api/orders.
    const groups = groupInventoryItems(order.items);
    for (const g of groups) {
      const row = await tx.productInventory.findFirst({
        where: { warehouseId: order.warehouseId, productId: g.productId, variantId: g.variantId },
      });
      if (row) {
        await tx.productInventory.update({
          where: { id: row.id },
          data: { availableStock: { increment: g.quantity } },
        });
      }
      await tx.product.updateMany({
        where: { id: g.productId, shippingStock: { gte: g.quantity } },
        data: { shippingStock: { decrement: g.quantity } },
      });
    }
    await tx.order.delete({ where: { id: order.id } });
    const otherOrders = await tx.order.count({ where: { customerId: order.customerId } });
    let customerDeleted = false;
    if (otherOrders === 0) {
      await tx.customer.delete({ where: { id: order.customerId } });
      customerDeleted = true;
    }
    return { found: true, snapshot, customerDeleted };
  }, { maxWait: 15000, timeout: 60000 });
  return NextResponse.json({ success: true, ...result });
}
