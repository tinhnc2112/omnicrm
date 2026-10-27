import { NextRequest, NextResponse } from "next/server";
import { getOrders, saveOrders, getProducts, saveProducts } from "@/lib/dataStorage";
import { Order, OrderStatus } from "@/types";

export async function GET() {
  const orders = getOrders();
  return NextResponse.json({ success: true, data: orders });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      customerId,
      customerName,
      customerPhone,
      customerAddress,
      items,
      shippingFee,
      discount,
      carrierProvider,
      warehouseId,
      internalNote,
      printNote,
      paymentMethod,
      channelId,
      channelName,
      pageId,
      pageName,
    } = body;

    const finalCustomerName = customerName && customerName.trim() ? customerName.trim() : "Khách Facebook";
    const rawPageId = pageId || (channelId ? channelId.replace(/^fb_/, "") : "");
    const finalPageName = pageName || channelName || "Fanpage Facebook";

    const currentOrders = getOrders();
    const orderItems = Array.isArray(items) ? items : [];

    // Tính tổng tiền hàng
    const totalAmount = orderItems.reduce(
      (sum: number, it: any) => sum + (Number(it.price || it.unitPrice || it.totalPrice) || 0) * (Number(it.quantity) || 1),
      0
    );
    const ship = Number(shippingFee) || 0;
    const disc = Number(discount) || 0;
    const codAmount = Math.max(0, totalAmount + ship - disc);

    const orderCount = currentOrders.length + 1;
    const orderCode = `DH-${1000 + orderCount}`;

    const newOrder: Order = {
      id: `order_${Date.now()}`,
      orderCode,
      channelId: channelId || (rawPageId ? `fb_${rawPageId}` : "fb_connected_page"),
      channelName: finalPageName,
      pageId: rawPageId,
      pageName: finalPageName,
      customerId: customerId || `cust_${Date.now()}`,
      customerName: finalCustomerName,
      customerPhone: customerPhone ? customerPhone.trim() : "",
      customerAddress: customerAddress ? customerAddress.trim() : "",
      warehouseId: warehouseId || "wh_default",
      warehouseName: "Kho Tổng",
      items: orderItems,
      totalAmount,
      shippingFee: ship,
      discount: disc,
      codAmount,
      isPaid: false,
      paymentMethod: paymentMethod || "COD",
      status: "NEW",
      carrierProvider: carrierProvider || "GHN",
      assignedSale: "Sale Trực Tuyến",
      internalNote: internalNote || "",
      printNote: printNote || "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    currentOrders.unshift(newOrder);
    saveOrders(currentOrders);

    // Trừ tồn kho sản phẩm tương ứng an toàn
    const products = getProducts();
    let productsUpdated = false;
    for (const item of orderItems) {
      const prod = products.find((p) => p.id === item.productId || p.sku === item.sku);
      if (prod) {
        if (typeof prod.availableStock === "number") {
          prod.availableStock = Math.max(0, prod.availableStock - (Number(item.quantity) || 1));
          productsUpdated = true;
        }
        if (typeof prod.shippingStock === "number") {
          prod.shippingStock = (prod.shippingStock || 0) + (Number(item.quantity) || 1);
          productsUpdated = true;
        }
        const prodAny = prod as any;
        if (Array.isArray(prodAny.inventory) && prodAny.inventory[0]) {
          prodAny.inventory[0].availableStock = Math.max(0, (prodAny.inventory[0].availableStock || 0) - (Number(item.quantity) || 1));
          prodAny.inventory[0].shippingStock = (prodAny.inventory[0].shippingStock || 0) + (Number(item.quantity) || 1);
          productsUpdated = true;
        }
      }
    }
    if (productsUpdated) {
      saveProducts(products);
    }

    return NextResponse.json({ success: true, data: newOrder });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      orderIds,
      orderId,
      status,
      carrier,
      customerName,
      customerPhone,
      customerAddress,
      printNote,
      internalNote,
      items,
      shippingFee,
      discount,
      totalAmount,
      codAmount,
    } = body;

    const targetIds = Array.isArray(orderIds) && orderIds.length > 0 ? orderIds : orderId ? [orderId] : [];

    if (targetIds.length === 0) {
      return NextResponse.json({ error: "Chưa chọn đơn hàng" }, { status: 400 });
    }

    const currentOrders = getOrders();
    for (const o of currentOrders) {
      if (targetIds.includes(o.id)) {
        if (status) o.status = status as OrderStatus;
        if (carrier) o.carrierProvider = carrier;
        if (customerName !== undefined) o.customerName = customerName.trim();
        if (customerPhone !== undefined) o.customerPhone = customerPhone.trim();
        if (customerAddress !== undefined) o.customerAddress = customerAddress.trim();
        if (printNote !== undefined) o.printNote = printNote;
        if (internalNote !== undefined) o.internalNote = internalNote;
        if (Array.isArray(items)) o.items = items;
        if (shippingFee !== undefined) o.shippingFee = Number(shippingFee);
        if (discount !== undefined) o.discount = Number(discount);
        if (totalAmount !== undefined) o.totalAmount = Number(totalAmount);
        if (codAmount !== undefined) o.codAmount = Number(codAmount);
        o.updatedAt = new Date().toISOString();
      }
    }

    saveOrders(currentOrders);
    return NextResponse.json({ success: true, count: targetIds.length });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "Thiếu ID đơn hàng" }, { status: 400 });
    }

    const currentOrders = getOrders();
    const filtered = currentOrders.filter((o) => o.id !== id);
    saveOrders(filtered);

    return NextResponse.json({ success: true, message: "Đã xóa đơn hàng" });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
