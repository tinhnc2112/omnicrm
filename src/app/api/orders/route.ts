import { NextRequest, NextResponse } from "next/server";
import { getOrders } from "@/lib/dataStorage";
import { getPrisma } from "@/lib/prisma";
import { toOrder } from "@/lib/mappers";
import { validateOrderForCarrier } from "@/lib/orderShippingValidation";
import { chooseReusableNewOrder, normalizePhoneKey } from "@/lib/orderReuse";
import {
  creationSourceFromSystemNote,
  getOrderPaymentSummary,
  sanitizeInternalNote,
} from "@/lib/orderPayment";
import { OrderStatus } from "@/types";

// Danh sach truong hop le duoc phep sua qua PATCH (Chong Mass Assignment)
const ALLOWED_UPDATE_FIELDS = new Set([
  "status",
  "carrierProvider",
  "carrier",
  "customerName",
  "customerPhone",
  "customerAddress",
  "province",
  "district",
  "ward",
  "detailAddress",
  "printNote",
  "internalNote",
  "items",
  "shippingFee",
  "discount",
  "totalAmount",
  "codAmount",
  "paymentMethod",
  "assignedSale",
  "warehouseId",
  "warehouseName",
  "isPaid",
  "isFreeShipping",
  "transferAmount",
  "surcharge",
]);

const CANCELLED_OR_RETURNED = new Set(["CANCELLED", "RETURNED"]);

// Transaction tao/sua/xoa don chay nhieu query tuan tu tren pooled Neon:
// mac dinh Prisma chi cho 5s (timeout) + 2s cho ket noi (maxWait). Don
// nhieu mon vuot qua 5s thi Prisma huy transaction giua chung, query
// tiep theo chet voi loi "Transaction not found" (gap 06/12/2026 khi
// luu don 5 mon tren ban online). Tang len 60s/15s cho du.
const ORDER_TX_OPTS = { maxWait: 15000, timeout: 60000 };

function orderErrorResponse(action: string, error: unknown) {
  console.error(`[orders] ${action} failed:`, error);
  return NextResponse.json(
    {
      success: false,
      error: "Không lưu được đơn hàng. Dữ liệu chưa thay đổi, vui lòng thử lại.",
    },
    { status: 500 }
  );
}

/** Gom cac dong cung san pham + bien the (don co the co 2 dong trung ten
    nhu don 0008): tru kho 1 lan theo tong so luong, ket qua giong he
    xu ly tung dong. */
function groupOrderItems(orderItems: any[]) {
  const groups = new Map<string, { productId: string; variantId: string | null; quantity: number }>();
  for (const item of orderItems || []) {
    const productId = item?.productId;
    if (!productId) continue;
    const variantId = item.variantId || null;
    const key = `${productId}__${variantId ?? ""}`;
    const qty = Math.max(1, Number(item.quantity) || 1);
    const g = groups.get(key);
    if (g) g.quantity += qty;
    else groups.set(key, { productId, variantId, quantity: qty });
  }
  return [...groups.values()];
}

/** Chon dung dong ton kho nhu logic cu: uu tien dung (productId,
    variantId, kho), neu khong co thi dong dau tien cua san pham do
    theo warehouseId. `rows` da sap theo warehouseId asc. */
function pickInventoryRow(rows: any[], productId: string, variantId: string | null, warehouseId: string) {
  return (
    rows.find(
      (r: any) =>
        r.productId === productId && (r.variantId ?? null) === (variantId ?? null) && r.warehouseId === warehouseId
    ) ||
    rows.find((r: any) => r.productId === productId) ||
    null
  );
}

/** Tru ton kho trong 1 transaction: tru availableStock, cong shippingStock.
    Doc gom 1 lan (1 findMany ton kho + 1 findMany san pham) thay cho
    3 query doc/dong — don 5 mon giam tu ~25 query xuong ~13 query
    trong transaction, khoi vuot timeout. */
async function deductInventoryTx(tx: any, orderItems: any[], warehouseId: string) {
  const groups = groupOrderItems(orderItems);
  if (groups.length === 0) return;
  const prodIds = [...new Set(groups.map((g) => g.productId))];
  const rows = await tx.productInventory.findMany({
    where: { productId: { in: prodIds } },
    orderBy: { warehouseId: "asc" },
  });
  const prods = await tx.product.findMany({
    where: { id: { in: prodIds } },
    select: { id: true, allowNegativeStock: true },
  });
  const allowNeg = new Map(prods.map((p: any) => [p.id, !!p.allowNegativeStock]));
  for (const g of groups) {
    const target = pickInventoryRow(rows, g.productId, g.variantId, warehouseId);
    if (!target) continue;
    const nextAvailable = (target.availableStock ?? 0) - g.quantity;
    // Cap nhat ban sao trong bo nho de dong sau cung nham dong ton kho
    // nay doc dung so ton moi (giong xu ly tuan tu truoc day).
    const clamped = nextAvailable < 0 && !allowNeg.get(g.productId) ? 0 : nextAvailable;
    target.availableStock = clamped;
    await tx.productInventory.update({
      where: { id: target.id },
      data: { availableStock: clamped },
    });
    await tx.product.update({
      where: { id: g.productId },
      data: { shippingStock: { increment: g.quantity } },
    });
  }
}

/** Hoan ton kho trong 1 transaction: cong availableStock, tru shippingStock.
    Doc gom 1 lan nhu deductInventoryTx; cac phep cong/tru dung increment/
    decrement nen khong bi doc cu khi 2 dong cung nham 1 dong ton kho. */
async function restoreInventoryTx(tx: any, orderItems: any[], warehouseId: string) {
  const groups = groupOrderItems(orderItems);
  if (groups.length === 0) return;
  const prodIds = [...new Set(groups.map((g) => g.productId))];
  const rows = await tx.productInventory.findMany({
    where: { productId: { in: prodIds } },
    orderBy: { warehouseId: "asc" },
  });
  for (const g of groups) {
    const target = pickInventoryRow(rows, g.productId, g.variantId, warehouseId);
    if (!target) continue;
    await tx.productInventory.update({
      where: { id: target.id },
      data: { availableStock: { increment: g.quantity } },
    });
    await tx.product.update({
      where: { id: g.productId },
      data: { shippingStock: { decrement: g.quantity } },
    });
    // shippingStock khong am.
    await tx.product.updateMany({
      where: { id: g.productId, shippingStock: { lt: 0 } },
      data: { shippingStock: 0 },
    });
  }
}

export async function GET() {
  const orders = await getOrders();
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
      province,
      district,
      ward,
      detailAddress,
      customerAvatar,
      items,
      shippingFee,
      discount,
      surcharge,
      transferAmount,
      isFreeShipping,
      carrierProvider,
      warehouseId,
      internalNote,
      printNote,
      paymentMethod,
      channelId,
      channelName,
      pageId,
      pageName,
      tags,
      reuseOpenNewOrder,
      orderSource,
      creationSource,
    } = body;

    // Dia chi co cau truc tu picker (submitCreateOrder gui kem chuoi
    // dia chi): "" khi khong chon — khong mac dinh tinh, khong doan.
    const addrProvince = (province || "").trim();
    const addrDistrict = (district || "").trim();
    const addrWard = (ward || "").trim();
    const addrDetail = (detailAddress || "").trim();
    const finalCustomerName = customerName && customerName.trim() ? customerName.trim() : "Khách Facebook";
    const rawPageId = pageId || (channelId ? channelId.replace(/^fb_/, "") : "");
    const finalPageName = pageName || channelName || "Fanpage Facebook";
    const orderItems = Array.isArray(items) ? items : [];

    const subtotalAmount = Math.max(
      0,
      orderItems.reduce(
        (sum: number, it: any) =>
          sum + Math.max(0, Number(it.price || it.unitPrice || it.totalPrice) || 0) * Math.max(1, Number(it.quantity) || 1),
        0
      )
    );
    const freeShipping = isFreeShipping === true;
    const ship = freeShipping ? 0 : Math.max(0, Number(shippingFee) || 0);
    const disc = Math.max(0, Number(discount) || 0);
    const surchargeAmount = Math.max(0, Number(surcharge) || 0);
    const totalAmount = Math.max(0, subtotalAmount + ship + surchargeAmount - disc);
    const transferAmountValue =
      transferAmount === undefined && paymentMethod === "BANK_TRANSFER"
        ? totalAmount
        : Math.max(0, Number(transferAmount) || 0);
    const paymentSummary = getOrderPaymentSummary({
      totalAmount,
      transferAmount: transferAmountValue,
    });
    const codAmount = paymentSummary.remainingCodAmount;
    const cleanInternalNote = sanitizeInternalNote(
      typeof internalNote === "string" ? internalNote : null
    );
    const inferredCreationSource = creationSourceFromSystemNote(internalNote);

    const prisma = getPrisma();

    // Kiem tra productId/variantId co that trong Neon truoc khi tao don —
    // bao loi ro ten san pham thay vi loi Prisma FK tho
    // ("order_items_productId_fkey"). Don co bien the tung bi gui
    // productId ghep "prodId_variantId" nen can chan o day.
    if (orderItems.length > 0) {
      const missingId = orderItems.find((it: any) => !it.productId);
      if (missingId) {
        return NextResponse.json(
          { error: `Dòng sản phẩm "${missingId.productName || "không tên"}" thiếu mã sản phẩm, vui lòng chọn lại sản phẩm.` },
          { status: 400 }
        );
      }
      const prodIds = [...new Set(orderItems.map((it: any) => String(it.productId)))];
      const varIds = [
        ...new Set(orderItems.map((it: any) => it.variantId).filter(Boolean).map(String)),
      ];
      // 2 doc doc lap (san pham / bien the) chay song song thay cho
      // 2 await noi tiep — thu tu kiem tra loi giu nguyen ben duoi.
      const [existingProds, existingVars] = await Promise.all([
        prisma.product.findMany({
          where: { id: { in: prodIds } },
          select: { id: true },
        }),
        varIds.length > 0
          ? prisma.productVariant.findMany({
              where: { id: { in: varIds } },
              select: { id: true },
            })
          : Promise.resolve([] as { id: string }[]),
      ]);
      const existingProdIds = new Set(existingProds.map((p) => p.id));
      const badProd = orderItems.find((it: any) => !existingProdIds.has(String(it.productId)));
      if (badProd) {
        return NextResponse.json(
          { error: `Sản phẩm "${badProd.productName || badProd.productId}" không còn trong danh mục, vui lòng chọn lại sản phẩm.` },
          { status: 400 }
        );
      }
      if (varIds.length > 0) {
        const existingVarIds = new Set(existingVars.map((v) => v.id));
        const badVar = orderItems.find(
          (it: any) => it.variantId && !existingVarIds.has(String(it.variantId))
        );
        if (badVar) {
          return NextResponse.json(
            { error: `Phiên bản "${badVar.productName || badVar.variantId}" không còn trong danh mục, vui lòng chọn lại sản phẩm.` },
            { status: 400 }
          );
        }
      }
    }

    // Kho mac dinh: uu tien warehouseId gui len (map id legacy wh_default /
    // wh_kinh_mon ve kho mac dinh), roi moi den kho mac dinh, kho dau tien.
    const LEGACY_WH = new Set(["wh_default", "wh_kinh_mon"]);
    // 4 nhom doc doc lap (kho / kenh / khach / ma don) chay song song
    // trong 1 Promise.all thay cho ~7 await noi tiep. Chuoi fallback
    // ben trong kho va kenh giu nguyen thu tu; thu tu kiem tra loi
    // (kho -> kenh -> khach -> ma don) cung giu nguyen ben duoi.
    const resolveWarehouse = (async (): Promise<string> => {
      if (warehouseId && !LEGACY_WH.has(warehouseId)) {
        const wh = await prisma.warehouse.findUnique({ where: { id: warehouseId } });
        if (wh) return wh.id;
      }
      const defWh = await prisma.warehouse.findFirst({ where: { isDefault: true } });
      if (defWh) return defWh.id;
      const firstWh = await prisma.warehouse.findFirst();
      return firstWh ? firstWh.id : "";
    })();
    // Kênh: KHÔNG tự tạo kênh placeholder (trước đây fallback
    // "fb_connected_page" + upsert đã sinh kênh ảo "Fanpage Facebook").
    // Chỉ dùng kênh đã có trong Neon: ưu tiên kênh được gửi lên (phải còn
    // đang kết nối), nếu không có thì dùng Trang Facebook chính đang kết
    // nối (isCombined — Trang gộp mặc định, vd Gia vị Kinh Môn). Không có
    // Trang nào đang kết nối thì báo lỗi thay vì tạo kênh ảo.
    const requestedChannelId =
      channelId || (rawPageId ? `fb_${rawPageId}` : "");
    const resolveChannel = (async () => {
      let channelRow = requestedChannelId
        ? await prisma.channel.findUnique({ where: { id: requestedChannelId } })
        : null;
      if (channelRow && !channelRow.isConnected) channelRow = null;
      if (!channelRow) {
        channelRow = await prisma.channel.findFirst({
          where: { type: "FACEBOOK_PAGE", isConnected: true },
          orderBy: [{ isCombined: "desc" }, { createdAt: "asc" }],
        });
      }
      return channelRow;
    })();
    // Khach: dung khach co san neu co, khong thi tao placeholder (de don
    // khong tro toi customerId khong ton tai — FK Order.customerId).
    const finalCustomerId = customerId || `cust_${Date.now()}`;
    const [finalWarehouseId, channelRow] = await Promise.all([
      resolveWarehouse,
      resolveChannel,
    ]);
    if (!finalWarehouseId) {
      return NextResponse.json({ error: "Chưa có kho hàng nào." }, { status: 400 });
    }
    if (!channelRow) {
      return NextResponse.json(
        { error: "Không xác định được kênh bán hàng, vui lòng chọn Trang trước khi tạo đơn." },
        { status: 400 }
      );
    }
    const finalChannelId = channelRow.id;

    // Địa chỉ trong payload là snapshot của đơn. Không ghi ngược thành
    // địa chỉ mặc định của hồ sơ khách nếu không có xác nhận riêng.
    const orderItemCreateData = orderItems.map((it: any) => ({
      id: it.id || undefined,
      productId: it.productId,
      variantId: it.variantId || null,
      productName: it.productName || "",
      sku: it.sku || "",
      quantity: Math.max(1, Number(it.quantity) || 1),
      unitPrice: Number(it.unitPrice ?? it.price ?? 0) || 0,
      discount: Number(it.discount) || 0,
      totalPrice:
        (Number(it.unitPrice ?? it.price ?? 0) || 0) * Math.max(1, Number(it.quantity) || 1),
      weightGrams: Number(it.weightGrams) || 0,
    }));
    const shouldReuseOpenNewOrder = reuseOpenNewOrder === true;
    const requestedCreationSource =
      typeof creationSource === "string" && /^[a-z0-9_-]{1,40}$/i.test(creationSource)
        ? creationSource
        : typeof orderSource === "string" && /^[a-z0-9_-]{1,40}$/i.test(orderSource)
          ? orderSource
          : null;
    const safeOrderSource =
      requestedCreationSource || inferredCreationSource || "api";

    // Tao/cap nhat don + tru kho trong 1 transaction. Khoa tu van theo
    // khach/SDT de 2 request dong thoi tu hoi thoai khong cung tao trung;
    // khoa rieng cho ma don de 2 don moi khac khach khong trung code.
    const result = await prisma.$transaction(async (tx: any) => {
      const reuseLockKey = shouldReuseOpenNewOrder
        ? `omnicrm:order-reuse:${normalizePhoneKey(customerPhone) || finalCustomerId}`
        : `omnicrm:order-create:${finalCustomerId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${reuseLockKey}))`;

      await tx.customer.upsert({
        where: { id: finalCustomerId },
        create: {
          id: finalCustomerId,
          name: finalCustomerName,
          phone: customerPhone ? customerPhone.trim() : null,
          avatar: customerAvatar || "",
          province: "",
          district: "",
          ward: "",
          detailAddress: "",
          fullAddress: null,
          totalOrders: 0,
          totalSpent: 0,
          returnRate: 0,
          isBlacklisted: false,
        },
        update: {},
      });

      // Chi duong hoi thoai/POS/modal moi gui reuseOpenNewOrder. Server
      // tu tim don NEW trong DB nen frontend stale/chua tai orders cung
      // khong sinh don trung. Tao tay o tab Don hang va nhan ban don
      // khong gui co nay nen van tao don moi nhu truoc.
      if (shouldReuseOpenNewOrder) {
        const candidates = await tx.order.findMany({
          where: { status: "NEW" },
          include: { items: true },
          orderBy: { createdAt: "desc" },
        });
        const target = chooseReusableNewOrder(candidates, finalCustomerId, customerPhone);
        if (target) {
          if (target.items.length > 0) {
            await restoreInventoryTx(tx, target.items, target.warehouseId);
          }
          await tx.orderItem.deleteMany({ where: { orderId: target.id } });
          const mergedTags = Array.from(
            new Set([
              ...(Array.isArray(target.tags) ? target.tags : []),
              ...(Array.isArray(tags)
                ? tags.map((t: any) => String(t).trim()).filter(Boolean)
                : []),
            ])
          );
          const updated = await tx.order.update({
            where: { id: target.id },
            data: {
              warehouseId: finalWarehouseId,
              paymentMethod: paymentMethod === "BANK_TRANSFER" ? "BANK_TRANSFER" : "COD",
              isFreeShipping: freeShipping,
              isPaid: paymentSummary.isPaid,
              transferAmount: transferAmountValue,
              surcharge: surchargeAmount,
              creationSource: (target as any).creationSource || safeOrderSource,
              subtotal: subtotalAmount,
              shippingFee: ship,
              discount: disc,
              totalAmount,
              codAmount,
              customerName: finalCustomerName,
              customerPhone: customerPhone ? customerPhone.trim() : target.customerPhone,
              shippingProvince: addrProvince || target.shippingProvince,
              shippingDistrict: addrDistrict || target.shippingDistrict,
              shippingWard: addrWard || target.shippingWard,
              shippingAddress: addrDetail || target.shippingAddress,
              fullAddress: customerAddress?.trim() ? customerAddress.trim() : target.fullAddress,
              internalNote:
                cleanInternalNote?.trim()
                  ? cleanInternalNote
                  : sanitizeInternalNote(target.internalNote),
              printNote: printNote?.trim() ? printNote : target.printNote,
              carrierProvider: carrierProvider || target.carrierProvider,
              tags: mergedTags,
              pageId: rawPageId || target.pageId,
              pageName: rawPageId ? finalPageName : target.pageName,
              customerAddress: customerAddress?.trim()
                ? customerAddress.trim()
                : target.customerAddress,
              items: { create: orderItemCreateData },
            },
            include: { items: true, customer: true, channel: true, warehouse: true },
          });
          await deductInventoryTx(tx, orderItems, finalWarehouseId);
          return { order: updated, reusedExistingOrder: true };
        }
      }

      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"omnicrm:order-code"}))`;
      const allCodes = await tx.order.findMany({ select: { code: true } });
      let maxNum = 0;
      for (const r of allCodes) {
        const n = /^\d+$/.test(r.code || "") ? parseInt(r.code, 10) : 0;
        if (n > maxNum) maxNum = n;
      }
      const orderCode = String(maxNum + 1).padStart(4, "0");
      const order = await tx.order.create({
        data: {
          id: `order_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          code: orderCode,
          customerId: finalCustomerId,
          channelId: finalChannelId,
          warehouseId: finalWarehouseId,
          assignedSaleName: "Sale Trực Tuyến",
          status: "NEW",
          paymentMethod: paymentMethod === "BANK_TRANSFER" ? "BANK_TRANSFER" : "COD",
          isFreeShipping: freeShipping,
          isPaid: paymentSummary.isPaid,
          transferAmount: transferAmountValue,
          surcharge: surchargeAmount,
          creationSource: safeOrderSource,
          subtotal: subtotalAmount,
          shippingFee: ship,
          discount: disc,
          totalAmount,
          codAmount,
          customerName: finalCustomerName,
          customerPhone: customerPhone ? customerPhone.trim() : "",
          shippingProvince: addrProvince,
          shippingDistrict: addrDistrict,
          shippingWard: addrWard,
          shippingAddress: addrDetail,
          fullAddress: customerAddress ? customerAddress.trim() : "",
          internalNote: cleanInternalNote,
          printNote: printNote || null,
          carrierProvider: carrierProvider || null,
          tags: Array.isArray(tags) ? tags.map((t: any) => String(t).trim()).filter(Boolean) : [],
          pageId: rawPageId || null,
          pageName: finalPageName,
          customerAddress: customerAddress ? customerAddress.trim() : null,
          items: { create: orderItemCreateData },
        },
        include: { items: true, customer: true, channel: true, warehouse: true },
      });
      await deductInventoryTx(tx, orderItems, finalWarehouseId);
      return { order, reusedExistingOrder: false };
    }, ORDER_TX_OPTS);

    console.log(
      `[orders] ${result.reusedExistingOrder ? "reuse-open-new" : "create-new"} code=${result.order.code} source=${safeOrderSource}`
    );
    return NextResponse.json({
      success: true,
      data: toOrder(result.order),
      created: !result.reusedExistingOrder,
      reusedExistingOrder: result.reusedExistingOrder,
    });
  } catch (error: any) {
    return orderErrorResponse("create", error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const { orderIds, orderId } = body;

    const targetIds = Array.isArray(orderIds) && orderIds.length > 0 ? orderIds : orderId ? [orderId] : [];

    if (targetIds.length === 0) {
      return NextResponse.json({ error: "Chưa chọn đơn hàng" }, { status: 400 });
    }

    const prisma = getPrisma();
    // Chi doc cac don can sua (kem items) thay cho getOrders() doc TOAN BO
    // don kem full relations — PATCH chay sau moi lan day don / sua trang
    // thai nen chi phi cu tang tuyen tinh theo tong so don. Map qua toOrder
    // de giu dung shape cu (province/district/ward/detailAddress,
    // customerPhone fallback) ma validateOrderForCarrier va logic duoi day
    // van dung; thu tu createdAt desc giu nhu getOrders() cu.
    const targetRows = await prisma.order.findMany({
      where: { id: { in: targetIds } },
      include: { items: true },
      orderBy: { createdAt: "desc" },
    });
    const currentOrders = targetRows.map((r: any) => toOrder(r));
    const isPush = !!body.carrier;
    const pushed: Array<{ orderId: string; code: string }> = [];
    const blocked: Array<{
      orderId: string;
      code: string;
      missing: string[];
      missingLabels: string[];
    }> = [];
    const orderCodeOf = (o: any) => o.code || o.orderCode || o.id;

    // Day don sang DVVC: chi day don du SDT + dia chi + san pham.
    if (isPush) {
      for (const o of currentOrders) {
        if (!targetIds.includes(o.id)) continue;
        const check = validateOrderForCarrier(o);
        if (!check.ok) {
          blocked.push({
            orderId: o.id,
            code: orderCodeOf(o),
            missing: check.missing,
            missingLabels: check.missingLabels,
          });
        }
      }
    }

    const toUpdate = currentOrders.filter(
      (o) => targetIds.includes(o.id) && !blocked.some((b) => b.orderId === o.id)
    );

    // Cap nhat tung don trong 1 transaction chung (doi trang thai + hoan/tru kho).
    await prisma.$transaction(async (tx: any) => {
      for (const o of toUpdate) {
        const oldStatus = o.status;
        const newStatus = body.status as OrderStatus | undefined;

        if (newStatus && newStatus !== oldStatus) {
          if (!CANCELLED_OR_RETURNED.has(oldStatus) && CANCELLED_OR_RETURNED.has(newStatus)) {
            await restoreInventoryTx(tx, o.items, o.warehouseId);
          } else if (CANCELLED_OR_RETURNED.has(oldStatus) && !CANCELLED_OR_RETURNED.has(newStatus)) {
            await deductInventoryTx(tx, o.items, o.warehouseId);
          }
        }

        const patch: any = {};
        Object.keys(body).forEach((key) => {
          if (ALLOWED_UPDATE_FIELDS.has(key)) patch[key] = body[key];
        });
        // Map ten truong JSON -> Prisma.
        const data: any = {};
        if (patch.status !== undefined) data.status = patch.status;
        if (patch.carrierProvider !== undefined)
          // "" cung coi nhu xoa hang (ve null) — client gui "" khi muon
          // de trong cot VC; Prisma enum khong nhan "" nen phai doi null.
          data.carrierProvider = patch.carrierProvider || null;
        // bulkPushToCarrier gui "carrier" (khong phai "carrierProvider"):
        // phai map sang carrierProvider thi hang anh chon moi luu vao DB
        // (truoc day bi bo qua, don giu nguyen GHN mac dinh luc tao).
        else if (patch.carrier !== undefined) data.carrierProvider = patch.carrier;
        if (patch.customerName !== undefined) data.customerName = patch.customerName;
        if (patch.customerPhone !== undefined) data.customerPhone = patch.customerPhone;
        if (patch.customerAddress !== undefined) {
          data.customerAddress = patch.customerAddress;
          data.shippingAddress = patch.customerAddress;
        }
        // Dia chi co cau truc (POS ghi don NEW co san len draft): chi 4
        // truong nay duoc them vao whitelist — khong them truong van don
        // hay hang van chuyen. shippingAddress lay phan chi tiet thang
        // phan chi tiet trong customerAddress o tren.
        if (patch.province !== undefined) data.shippingProvince = patch.province || "";
        if (patch.district !== undefined) data.shippingDistrict = patch.district || "";
        if (patch.ward !== undefined) data.shippingWard = patch.ward || "";
        if (patch.detailAddress !== undefined) data.shippingAddress = patch.detailAddress || "";
        if (
          patch.province !== undefined ||
          patch.district !== undefined ||
          patch.ward !== undefined ||
          patch.detailAddress !== undefined
        ) {
          const fa = [
            patch.detailAddress !== undefined ? patch.detailAddress : o.detailAddress,
            patch.ward !== undefined ? patch.ward : o.ward,
            patch.district !== undefined ? patch.district : o.district,
            patch.province !== undefined ? patch.province : o.province,
          ]
            .filter(Boolean)
            .join(", ");
          data.fullAddress = fa;
        }
        if (patch.printNote !== undefined) data.printNote = patch.printNote;
        if (patch.internalNote !== undefined) {
          data.internalNote = sanitizeInternalNote(
            typeof patch.internalNote === "string" ? patch.internalNote : null
          );
          const inferredSource = creationSourceFromSystemNote(patch.internalNote);
          if (inferredSource && !o.creationSource) data.creationSource = inferredSource;
        }
        if (patch.shippingFee !== undefined) data.shippingFee = Math.max(0, Number(patch.shippingFee) || 0);
        if (patch.discount !== undefined) data.discount = Math.max(0, Number(patch.discount) || 0);
        if (patch.surcharge !== undefined) data.surcharge = Math.max(0, Number(patch.surcharge) || 0);
        if (patch.transferAmount !== undefined)
          data.transferAmount = Math.max(0, Number(patch.transferAmount) || 0);
        if (patch.isFreeShipping !== undefined) data.isFreeShipping = !!patch.isFreeShipping;
        if (patch.totalAmount !== undefined) data.totalAmount = Number(patch.totalAmount) || 0;
        if (patch.codAmount !== undefined) data.codAmount = Number(patch.codAmount) || 0;
        if (patch.paymentMethod !== undefined) data.paymentMethod = patch.paymentMethod;
        if (patch.assignedSale !== undefined) data.assignedSaleName = patch.assignedSale;
        if (patch.warehouseId !== undefined) data.warehouseId = patch.warehouseId;
        if (patch.isPaid !== undefined) data.isPaid = !!patch.isPaid;
        // items: thay toan bo chi tiet don (chi khi body gui items).
        // 1 createMany thay cho 1 create / dong.
        if (Array.isArray(patch.items)) {
          // Thay mon phai hoan kho mon cu + tru kho mon moi. Truoc day
          // PATCH chi thay order_items nen don tu tao trong (chua tru
          // kho) khi POS ghi mon len thi ton kho khong giam. Neu trang
          // thai cuoi la huy/hoan thi nhanh doi trang thai o tren da
          // hoan kho, khong dieu chinh them de tranh hoan 2 lan.
          const finalStatus = newStatus || oldStatus;
          const shouldAdjustItemInventory = !CANCELLED_OR_RETURNED.has(finalStatus);
          if (shouldAdjustItemInventory && o.items.length > 0) {
            await restoreInventoryTx(tx, o.items, o.warehouseId);
          }
          await tx.orderItem.deleteMany({ where: { orderId: o.id } });
          if (patch.items.length > 0) {
            await tx.orderItem.createMany({
              data: patch.items.map((it: any) => ({
                orderId: o.id,
                productId: it.productId,
                variantId: it.variantId || null,
                productName: it.productName || "",
                sku: it.sku || "",
                quantity: Math.max(1, Number(it.quantity) || 1),
                unitPrice: Number(it.unitPrice ?? it.price ?? 0) || 0,
                discount: Number(it.discount) || 0,
                totalPrice:
                  (Number(it.unitPrice ?? it.price ?? 0) || 0) * Math.max(1, Number(it.quantity) || 1),
                weightGrams: Number(it.weightGrams) || 0,
              })),
            });
          }
          // Tinh lai subtotal/totalAmount khi doi items (giu cac khoan
          // thanh toan hien tai neu patch khong gui lai).
          const itemsTotal = patch.items.reduce(
            (s: number, it: any) =>
              s + (Number(it.unitPrice ?? it.price ?? 0) || 0) * Math.max(1, Number(it.quantity) || 1),
            0
          );
          data.subtotal = itemsTotal;
          if (shouldAdjustItemInventory && patch.items.length > 0) {
            await deductInventoryTx(tx, patch.items, patch.warehouseId || o.warehouseId);
          }
        }
        const hasFinancialPatch =
          Array.isArray(patch.items) ||
          patch.shippingFee !== undefined ||
          patch.discount !== undefined ||
          patch.surcharge !== undefined ||
          patch.transferAmount !== undefined ||
          patch.isFreeShipping !== undefined;
        if (hasFinancialPatch) {
          const subtotalAmount =
            data.subtotal !== undefined ? Number(data.subtotal) || 0 : Number(o.subtotal) || 0;
          const freeShipping =
            data.isFreeShipping !== undefined ? !!data.isFreeShipping : !!o.isFreeShipping;
          const shipFee = freeShipping
            ? 0
            : data.shippingFee !== undefined
              ? Number(data.shippingFee) || 0
              : Number(o.shippingFee) || 0;
          const disc =
            data.discount !== undefined ? Number(data.discount) || 0 : Number(o.discount) || 0;
          const surchargeAmount =
            data.surcharge !== undefined ? Number(data.surcharge) || 0 : Number(o.surcharge) || 0;
          const totalAmount = Math.max(
            0,
            subtotalAmount + shipFee + surchargeAmount - disc
          );
          let transferAmountValue =
            data.transferAmount !== undefined
              ? Number(data.transferAmount) || 0
              : Number(o.transferAmount) || 0;
          // Don cu chi co isPaid, chua co transferAmount: coi nhu da
          // chuyen khoan du tong cu, nhung neu tong moi tang thi phan
          // chenh lech thanh COD con lai thay vi tu coi la da tra du.
          if (
            data.transferAmount === undefined &&
            transferAmountValue === 0 &&
            o.isPaid &&
            Number(o.totalAmount) > 0
          ) {
            transferAmountValue = Number(o.totalAmount) || 0;
          }
          const paymentSummary = getOrderPaymentSummary({
            totalAmount,
            transferAmount: transferAmountValue,
          });
          data.shippingFee = shipFee;
          data.discount = disc;
          data.surcharge = surchargeAmount;
          data.transferAmount = transferAmountValue;
          data.totalAmount = totalAmount;
          data.codAmount = paymentSummary.remainingCodAmount;
          data.isPaid = paymentSummary.isPaid;
        }
        if (Object.keys(data).length > 0) {
          await tx.order.update({ where: { id: o.id }, data });
        }
        if (isPush) pushed.push({ orderId: o.id, code: orderCodeOf(o) });
        // Doi trang thai sang WAITING_SHIPPER khi day don thanh cong.
        if (isPush && data.status === undefined) {
          await tx.order.update({
            where: { id: o.id },
            data: { status: "WAITING_SHIPPER" },
          });
        }
      }
    }, ORDER_TX_OPTS);

    if (isPush) {
      for (const id of targetIds) {
        if (!currentOrders.some((o: any) => o.id === id)) {
          blocked.push({
            orderId: id,
            code: id,
            missing: ["not-found"],
            missingLabels: ["Không tìm thấy đơn"],
          });
        }
      }
      return NextResponse.json({ success: true, count: pushed.length, pushed, blocked });
    }
    return NextResponse.json({ success: true, count: toUpdate.length });
  } catch (error: any) {
    return orderErrorResponse("update", error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "Thiếu ID đơn hàng" }, { status: 400 });
    }

    const prisma = getPrisma();
    const target = await prisma.order.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!target) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }

    // Xoa don + hoan kho (neu don chua huy/hoan) trong 1 transaction.
    await prisma.$transaction(async (tx: any) => {
      if (!CANCELLED_OR_RETURNED.has(target.status)) {
        await restoreInventoryTx(
          tx,
          target.items.map((it: any) => ({
            productId: it.productId,
            variantId: it.variantId,
            quantity: it.quantity,
          })),
          target.warehouseId
        );
      }
      await tx.order.delete({ where: { id } });
    }, ORDER_TX_OPTS);

    return NextResponse.json({ success: true, message: "Đã xóa đơn hàng và hoàn tồn kho" });
  } catch (error: any) {
    return orderErrorResponse("delete", error);
  }
}
