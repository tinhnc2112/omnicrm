import { NextRequest, NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { nextOrderCodeTx } from "@/lib/orderCode";
import {
  groupInventoryItems,
  normalizeAddressPatch,
  planInventoryDeduction,
} from "@/lib/orderApi";
import { parseVietnameseAddress } from "@/lib/vietnameseAddressParser";
import { isPlaceholderCustomerName } from "@/lib/customerNameLogic.js";
import {
  LANDI_PRODUCTS,
  matchCatalogJar,
  priceLandiOrder,
} from "@/lib/landiOrderLogic.js";

// POST /api/public/landi-order — nhan don tu landi Gia vi Kinh Mon
// (giavikinhmon.vercel.app). Route cong khai duy nhat tao don: gia va
// tong tien tinh lai phia server (landiOrderLogic), khong tin gia
// client, khong secret trong code landi. CORS chi 2 domain landi;
// honeypot + rate-limit IP/SDT + gioi han kich thuoc chong spam;
// idempotencyKey chong bam dat hai lan sinh don trung. Don tao dung
// cau truc don thuong (NEW, COD, tru ton kho, ghi chu trong — anh
// chot khong ghi chu mac dinh), creationSource "landi", KHONG tu
// day SPX.

const ALLOWED_ORIGINS = new Set([
  "https://giavikinhmon.vercel.app",
  "https://givikinhmon.vercel.app",
]);
const MAX_BODY_BYTES = 16384;
const ORDER_TX_OPTS = { maxWait: 15000, timeout: 60000 };

function corsHeaders(req: NextRequest): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  if (!ALLOWED_ORIGINS.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(req: NextRequest, body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: corsHeaders(req) });
}

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin") || "";
  if (!ALLOWED_ORIGINS.has(origin)) {
    return NextResponse.json({ error: "Origin không hợp lệ." }, { status: 403 });
  }
  return new NextResponse(null, { status: 204, headers: corsHeaders(req) });
}

// Rate-limit trong bo nho tung instance: du chan spam co ban ma khong
// can bang rieng. IP 5 don/10 phut, SDT 3 don/10 phut.
const rateBuckets = new Map<string, number[]>();
function rateLimited(key: string, limit: number, now: number): boolean {
  const windowMs = 10 * 60 * 1000;
  const hits = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    rateBuckets.set(key, hits);
    return true;
  }
  hits.push(now);
  rateBuckets.set(key, hits);
  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets) {
      if (v.every((t) => now - t >= windowMs)) rateBuckets.delete(k);
    }
  }
  return false;
}

class LandiOrderError extends Error {
  status = 409;
}

async function deductInventoryTx(tx: any, orderItems: any[], warehouseId: string) {
  const groups = groupInventoryItems(orderItems);
  if (groups.length === 0) return;
  const keys = groups
    .map((g) => `omnicrm:inventory:${warehouseId}:${g.productId}:${g.variantId ?? ""}`)
    .sort();
  for (const key of keys) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
  }
  const prodIds = [...new Set(groups.map((g) => g.productId))];
  const rows = await tx.productInventory.findMany({
    where: { warehouseId, productId: { in: prodIds } },
  });
  const prods = await tx.product.findMany({
    where: { id: { in: prodIds } },
    select: { id: true, allowNegativeStock: true },
  });
  const allowNeg = new Map<string, boolean>(
    prods.map((p: any) => [p.id, !!p.allowNegativeStock])
  );
  const plan = planInventoryDeduction(groups, rows, warehouseId, allowNeg);
  if (!plan.ok) throw new LandiOrderError(plan.error);
  for (const op of plan.ops) {
    const updated = await tx.productInventory.updateMany({
      where: op.allowNegative
        ? { id: op.rowId }
        : { id: op.rowId, availableStock: { gte: op.quantity } },
      data: { availableStock: { decrement: op.quantity } },
    });
    if (updated.count !== 1) {
      throw new LandiOrderError(
        "Tồn kho vừa thay đổi, không đủ để trừ cho đơn này. Vui lòng kiểm tra lại tồn kho."
      );
    }
    await tx.product.update({
      where: { id: op.productId },
      data: { shippingStock: { increment: op.quantity } },
    });
  }
}

export async function POST(req: NextRequest) {
  try {
    const origin = req.headers.get("origin");
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return json(req, { success: false, error: "Origin không hợp lệ." }, 403);
    }
    const contentLength = Number(req.headers.get("content-length") || 0);
    if (contentLength > MAX_BODY_BYTES) {
      return json(req, { success: false, error: "Dữ liệu đơn quá lớn." }, 413);
    }
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) {
      return json(req, { success: false, error: "Dữ liệu đơn quá lớn." }, 413);
    }
    let body: any;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(req, { success: false, error: "Dữ liệu đơn không hợp lệ." }, 400);
    }
    // Honeypot: o an "website" khach that khong bao gio dien.
    if (typeof body?.website === "string" && body.website.trim() !== "") {
      return json(req, { success: false, error: "Dữ liệu đơn không hợp lệ." }, 400);
    }

    const priced = priceLandiOrder(body);
    if (!priced.ok) return json(req, { success: false, error: priced.error }, 400);

    const now = Date.now();
    const ip =
      (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
    if (rateLimited(`ip:${ip}`, 5, now) || rateLimited(`phone:${priced.phone}`, 3, now)) {
      return json(
        req,
        { success: false, error: "Shop vừa nhận đơn của cô bác rồi ạ. Cô bác chờ ít phút hoặc nhắn Zalo 0702287597 giúp shop nhé." },
        429
      );
    }

    const idempotencyKey =
      typeof body?.idempotencyKey === "string" &&
      /^[A-Za-z0-9-]{8,64}$/.test(body.idempotencyKey)
        ? body.idempotencyKey
        : null;
    const idempotencyTag = idempotencyKey ? `landi:${idempotencyKey}` : null;

    const prisma = getPrisma();
    const [warehouse, channel, products] = await Promise.all([
      prisma.warehouse.findFirst({ where: { isDefault: true } }).then(
        (w: any) => w || prisma.warehouse.findFirst()
      ),
      prisma.channel.findFirst({
        where: { type: "FACEBOOK_PAGE", isConnected: true },
        orderBy: [{ isCombined: "desc" }, { createdAt: "asc" }],
      }),
      prisma.product.findMany({
        where: { isActive: true },
        include: { variants: true },
      }),
    ]);
    if (!warehouse) {
      return json(req, { success: false, error: "Shop chưa có kho hàng để nhận đơn." }, 500);
    }
    if (!channel) {
      return json(req, { success: false, error: "Shop chưa xác định được kênh bán hàng." }, 500);
    }
    const inventoryRows = await prisma.productInventory.findMany({
      where: { warehouseId: warehouse.id },
      select: { productId: true, variantId: true, availableStock: true },
    });

    const orderItems: any[] = [];
    for (const jar of priced.jarLines) {
      const matched = matchCatalogJar(products, inventoryRows, jar);
      if (!matched) {
        return json(
          req,
          {
            success: false,
            error: `Shop chưa có ${LANDI_PRODUCTS[jar.id].name} hũ ${jar.size}g trong danh mục, cô bác nhắn Zalo 0702287597 giúp shop nhé.`,
          },
          409
        );
      }
      orderItems.push({
        id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        productId: matched.product.id,
        variantId: matched.variant?.id ?? null,
        productName: matched.variant
          ? `${matched.product.name} (${matched.variant.name})`
          : matched.product.name,
        sku: matched.variant?.sku || matched.product.sku,
        quantity: jar.qty,
        unitPrice: jar.unitPrice,
        discount: 0,
        totalPrice: jar.unitPrice * jar.qty,
        weightGrams: jar.size,
      });
    }

    const normalizedAddress = normalizeAddressPatch(
      {},
      { customerAddress: priced.address },
      parseVietnameseAddress
    ) || {
      shippingProvince: "",
      shippingDistrict: "",
      shippingWard: "",
      shippingAddress: priced.address,
      fullAddress: priced.address,
      customerAddress: priced.address,
    };

    const tags = [
      "Landi giavikinhmon",
      priced.promoActive ? "Ưu đãi 1 giờ" : "Giá thường (hết ưu đãi)",
      ...priced.comboNames,
      ...(idempotencyTag ? [idempotencyTag] : []),
    ];

    const result = await prisma.$transaction(async (tx: any) => {
      if (idempotencyTag) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`omnicrm:landi:${idempotencyKey}`}))`;
        const existing = await tx.order.findFirst({
          where: { tags: { has: idempotencyTag } },
          select: { code: true, totalAmount: true },
        });
        if (existing) return { code: existing.code, totalAmount: Number(existing.totalAmount), duplicate: true };
      }

      // Khach theo SDT: co roi dung lai (khong ghi de ten that bang
      // placeholder), chua co thi tao moi.
      let customer = await tx.customer.findFirst({
        where: { phone: priced.phone },
        orderBy: { createdAt: "asc" },
      });
      if (!customer) {
        customer = await tx.customer.create({
          data: {
            id: `cust_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            name: priced.name,
            phone: priced.phone,
            totalOrders: 0,
            totalSpent: 0,
            returnRate: 0,
            isBlacklisted: false,
          },
        });
      } else if (isPlaceholderCustomerName(customer.name)) {
        customer = await tx.customer.update({
          where: { id: customer.id },
          data: { name: priced.name },
        });
      }

      const orderCode = await nextOrderCodeTx(tx);
      const order = await tx.order.create({
        data: {
          id: `order_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          code: orderCode,
          customerId: customer.id,
          channelId: channel.id,
          warehouseId: warehouse.id,
          assignedSaleName: "Sale Trực Tuyến",
          status: "NEW",
          paymentMethod: "COD",
          isFreeShipping: priced.shippingFee === 0,
          isPaid: false,
          transferAmount: 0,
          surcharge: 0,
          creationSource: "landi",
          subtotal: priced.subtotal,
          shippingFee: priced.shippingFee,
          discount: priced.discount,
          totalAmount: priced.totalAmount,
          codAmount: priced.totalAmount,
          customerName: priced.name,
          customerPhone: priced.phone,
          shippingProvince: normalizedAddress.shippingProvince,
          shippingDistrict: normalizedAddress.shippingDistrict,
          shippingWard: normalizedAddress.shippingWard,
          shippingAddress: normalizedAddress.shippingAddress,
          fullAddress: normalizedAddress.fullAddress || priced.address,
          internalNote: null,
          printNote: null,
          carrierProvider: null,
          tags,
          pageId: null,
          pageName: "Landi giavikinhmon.vercel.app",
          customerAddress: priced.address,
          items: { create: orderItems },
        },
        select: { code: true, totalAmount: true },
      });
      await deductInventoryTx(tx, orderItems, warehouse.id);
      return { code: order.code, totalAmount: Number(order.totalAmount), duplicate: false };
    }, ORDER_TX_OPTS);

    console.log(`[landi-order] code=${result.code} duplicate=${result.duplicate} total=${result.totalAmount}`);
    return json(req, {
      success: true,
      orderCode: result.code,
      totalAmount: result.totalAmount,
      shippingFee: priced.shippingFee,
      discount: priced.discount,
      duplicate: result.duplicate,
    });
  } catch (error: any) {
    if (error instanceof LandiOrderError) {
      return json(req, { success: false, error: error.message }, error.status);
    }
    console.error("[landi-order] failed:", error);
    return json(
      req,
      { success: false, error: "Shop chưa nhận được đơn. Cô bác thử lại hoặc nhắn Zalo 0702287597 giúp shop nhé." },
      500
    );
  }
}
