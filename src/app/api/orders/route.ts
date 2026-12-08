import { NextRequest, NextResponse } from "next/server";
import { getOrders, getOrdersPage } from "@/lib/dataStorage";
import { getPrisma } from "@/lib/prisma";
import { toOrder } from "@/lib/mappers";
import { validateOrderForCarrier } from "@/lib/orderShippingValidation";
import { chooseReusableNewOrder, normalizePhoneKey } from "@/lib/orderReuse";
import {
  creationSourceFromSystemNote,
  sanitizeInternalNote,
} from "@/lib/orderPayment";
import { OrderStatus } from "@/types";
import {
  CARRIER_PROVIDERS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  checkItemsAgainstCatalog,
  computeOrderFinancials,
  duplicateOrderWhere,
  hasAddressPatch,
  normalizeAddressPatch,
  normalizeOrderItems,
  parseMoneyField,
  parseOrdersQuery,
  type NormalizedOrderItem,
} from "@/lib/orderApi";
import { nextOrderCodeTx } from "@/lib/orderCode";
import { normalizeVietnamesePhone, parseVietnameseAddress } from "@/lib/vietnameseAddressParser";

// Danh sach truong hop le duoc phep sua qua PATCH (Chong Mass Assignment).
// totalAmount/codAmount/isPaid KHONG nam trong danh sach: server tu tinh
// tu mon + phi ship + giam gia + phu thu + chuyen khoan, client gui len
// cung bi bo qua (audit: truoc day PATCH nhan thang 3 truong nay).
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
  "fullAddress",
  "receiverName",
  "receiverPhone",
  "carrierNote",
  "printNote",
  "internalNote",
  "items",
  "shippingFee",
  "discount",
  "paymentMethod",
  "assignedSale",
  "warehouseId",
  "warehouseName",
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

/** Kiem tra mon doi chieu danh muc: san pham ton tai, bien the ton tai
    va thuoc dung san pham. 2 query doc song song, select hep. */
async function validateItemsAgainstCatalog(
  prisma: any,
  items: NormalizedOrderItem[]
): Promise<string | null> {
  if (items.length === 0) return null;
  const prodIds = [...new Set(items.map((it) => it.productId))];
  const varIds = [...new Set(items.map((it) => it.variantId).filter(Boolean))] as string[];
  const [products, variants] = await Promise.all([
    prisma.product.findMany({ where: { id: { in: prodIds } }, select: { id: true } }),
    varIds.length > 0
      ? prisma.productVariant.findMany({
          where: { id: { in: varIds } },
          select: { id: true, productId: true },
        })
      : Promise.resolve([]),
  ]);
  return checkItemsAgainstCatalog(items, products, variants);
}

function badRequest(error: string) {
  return NextResponse.json({ success: false, error }, { status: 400 });
}

/**
 * GET /api/orders
 * - Khong tham so: tuong thich nguoc — tra toan bo don nhu cu (data la
 *   mang don day du) kem meta { total, countsByStatus, summary }.
 * - Co tham so (page/pageSize/cursor/q/status/dateFrom/dateTo/
 *   channelId/warehouseId/customerId/carrierProvider): phan trang +
 *   loc + tim kiem phia server. data la trang don (shape don giu
 *   nguyen), meta { total, page, pageSize, totalPages, nextCursor,
 *   countsByStatus (loc khong kem status, cho tab trang thai),
 *   summary (tong hop theo loc: so don, tien hang, phi ship, giam
 *   gia, phu thu, chuyen khoan, tong, COD, tong so luong mon) }.
 *   Sap xep createdAt desc, id desc. cursor (tu nextCursor) thay cho
 *   page de cuon on dinh khi co don moi chen vao.
 */
export async function GET(req: NextRequest) {
  const query = parseOrdersQuery(req.nextUrl.searchParams);
  if (query.error) return badRequest(query.error);
  if (!query.paginated) {
    const orders = await getOrders();
    const countsByStatus: Record<string, number> = {};
    const summary = {
      orderCount: orders.length,
      subtotal: 0,
      shippingFee: 0,
      discount: 0,
      surcharge: 0,
      transferAmount: 0,
      totalAmount: 0,
      codAmount: 0,
      itemQuantity: 0,
    };
    for (const o of orders) {
      countsByStatus[o.status] = (countsByStatus[o.status] || 0) + 1;
      summary.subtotal += o.subtotal || 0;
      summary.shippingFee += o.shippingFee || 0;
      summary.discount += o.discount || 0;
      summary.surcharge += o.surcharge || 0;
      summary.transferAmount += o.transferAmount || 0;
      summary.totalAmount += o.totalAmount || 0;
      summary.codAmount += o.codAmount || 0;
      summary.itemQuantity += (o.items || []).reduce(
        (sum: number, it: any) => sum + (Number(it.quantity) || 0),
        0
      );
    }
    return NextResponse.json({
      success: true,
      data: orders,
      meta: {
        total: orders.length,
        page: 1,
        pageSize: orders.length,
        totalPages: 1,
        nextCursor: null,
        countsByStatus,
        summary,
      },
    });
  }
  const result = await getOrdersPage(query);
  return NextResponse.json({
    success: true,
    data: result.orders,
    meta: {
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
      nextCursor: result.nextCursor,
      countsByStatus: result.countsByStatus,
      summary: result.summary,
    },
  });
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

    // Validate mon + tien truoc khi cham DB: so luong nguyen >= 1, don
    // gia/phi ship/giam gia/phu thu/chuyen khoan huu han >= 0. Tong,
    // COD, isPaid do server tinh (computeOrderFinancials), khong nhan
    // tu client.
    const normalizedItems = normalizeOrderItems(items === undefined ? [] : items);
    if (!normalizedItems.ok) return badRequest(normalizedItems.error);
    const orderItems = normalizedItems.items;
    const moneyFields: Record<string, number> = {};
    for (const [key, value] of Object.entries({
      shippingFee,
      discount,
      surcharge,
      transferAmount,
    })) {
      if (value === undefined) {
        moneyFields[key] = 0;
        continue;
      }
      const parsed = parseMoneyField(value);
      if (parsed === null) return badRequest(`Giá trị ${key} không hợp lệ.`);
      moneyFields[key] = parsed;
    }
    if (
      paymentMethod !== undefined &&
      !(PAYMENT_METHODS as readonly string[]).includes(paymentMethod)
    ) {
      return badRequest("Phương thức thanh toán không hợp lệ.");
    }
    if (
      carrierProvider &&
      !(CARRIER_PROVIDERS as readonly string[]).includes(carrierProvider)
    ) {
      return badRequest("Hãng vận chuyển không hợp lệ.");
    }
    if (
      (customerName !== undefined && typeof customerName !== "string") ||
      (customerPhone !== undefined && typeof customerPhone !== "string")
    ) {
      return badRequest("Tên khách hàng / số điện thoại không hợp lệ.");
    }

    // Dia chi mot nguon nhat quan: co cau truc picker thi cau truc
    // thang (full/customerAddress ghep tu detail+ward+district+
    // province); chi co chuoi tho thi tach lai de dien cau truc.
    const normalizedAddress = normalizeAddressPatch(
      {},
      { customerAddress, fullAddress: body.fullAddress, province, district, ward, detailAddress },
      parseVietnameseAddress
    ) || {
      shippingProvince: "",
      shippingDistrict: "",
      shippingWard: "",
      shippingAddress: "",
      fullAddress: "",
      customerAddress: null,
    };
    const addrProvince = normalizedAddress.shippingProvince;
    const addrDistrict = normalizedAddress.shippingDistrict;
    const addrWard = normalizedAddress.shippingWard;
    const addrDetail = normalizedAddress.shippingAddress;
    const finalCustomerName = customerName && customerName.trim() ? customerName.trim() : "Khách Facebook";
    const rawPageId = pageId || (channelId ? channelId.replace(/^fb_/, "") : "");
    const finalPageName = pageName || channelName || "Fanpage Facebook";

    const freeShipping = isFreeShipping === true;
    const preliminary = computeOrderFinancials({
      items: orderItems,
      shippingFee: moneyFields.shippingFee,
      discount: moneyFields.discount,
      surcharge: moneyFields.surcharge,
      transferAmount: 0,
      isFreeShipping: freeShipping,
    });
    const transferAmountValue =
      transferAmount === undefined && paymentMethod === "BANK_TRANSFER"
        ? preliminary.totalAmount
        : moneyFields.transferAmount;
    const financials = computeOrderFinancials({
      items: orderItems,
      shippingFee: moneyFields.shippingFee,
      discount: moneyFields.discount,
      surcharge: moneyFields.surcharge,
      transferAmount: transferAmountValue,
      isFreeShipping: freeShipping,
    });
    const subtotalAmount = financials.subtotal;
    const ship = financials.shippingFee;
    const disc = financials.discount;
    const surchargeAmount = financials.surcharge;
    const totalAmount = financials.totalAmount;
    const paymentSummary = { isPaid: financials.isPaid };
    const codAmount = financials.codAmount;
    const cleanInternalNote = sanitizeInternalNote(
      typeof internalNote === "string" ? internalNote : null
    );
    const inferredCreationSource = creationSourceFromSystemNote(internalNote);

    const prisma = getPrisma();

    // Kiem tra productId/variantId co that va bien the thuoc dung san
    // pham truoc khi tao don — bao loi ro ten san pham thay vi loi
    // Prisma FK tho ("order_items_productId_fkey").
    const catalogError = await validateItemsAgainstCatalog(prisma, orderItems);
    if (catalogError) return badRequest(catalogError);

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
    const orderItemCreateData = orderItems.map((it) => ({
      id: it.id,
      productId: it.productId,
      variantId: it.variantId,
      productName: it.productName,
      sku: it.sku,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      discount: it.discount,
      totalPrice: it.totalPrice,
      weightGrams: it.weightGrams,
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
        // Chi doc ung vien theo customerId/SDT (WHERE), khong doc toan
        // bo don NEW. chooseReusableNewOrder doi chieu lai SDT da chuan
        // hoa nen ung vien endsWith trung gia bi loai.
        const dupWhere = duplicateOrderWhere(
          finalCustomerId,
          normalizeVietnamesePhone(customerPhone || "") || customerPhone
        );
        const candidates: any[] = dupWhere
          ? await tx.order.findMany({
              where: { status: "NEW", ...dupWhere },
              include: { items: true },
              orderBy: { createdAt: "desc" },
            })
          : [];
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
              shippingProvince: normalizedAddress.fullAddress
                ? addrProvince
                : target.shippingProvince,
              shippingDistrict: normalizedAddress.fullAddress
                ? addrDistrict
                : target.shippingDistrict,
              shippingWard: normalizedAddress.fullAddress ? addrWard : target.shippingWard,
              shippingAddress: normalizedAddress.fullAddress
                ? addrDetail
                : target.shippingAddress,
              fullAddress: normalizedAddress.fullAddress || target.fullAddress,
              internalNote:
                cleanInternalNote?.trim()
                  ? cleanInternalNote
                  : sanitizeInternalNote(target.internalNote),
              printNote: printNote?.trim() ? printNote : target.printNote,
              carrierProvider: carrierProvider || target.carrierProvider,
              tags: mergedTags,
              pageId: rawPageId || target.pageId,
              pageName: rawPageId ? finalPageName : target.pageName,
              customerAddress: normalizedAddress.customerAddress || target.customerAddress,
              items: { create: orderItemCreateData },
            },
            include: { items: true, customer: true, channel: true, warehouse: true },
          });
          await deductInventoryTx(tx, orderItems, finalWarehouseId);
          return { order: updated, reusedExistingOrder: true };
        }
      }

      const orderCode = await nextOrderCodeTx(tx);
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
          fullAddress: normalizedAddress.fullAddress,
          internalNote: cleanInternalNote,
          printNote: printNote || null,
          carrierProvider: carrierProvider || null,
          tags: Array.isArray(tags) ? tags.map((t: any) => String(t).trim()).filter(Boolean) : [],
          pageId: rawPageId || null,
          pageName: finalPageName,
          customerAddress: normalizedAddress.customerAddress,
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

    const rawTargetIds =
      Array.isArray(orderIds) && orderIds.length > 0 ? orderIds : orderId ? [orderId] : [];
    const targetIds = [
      ...new Set(rawTargetIds.filter((id: unknown) => typeof id === "string" && id)),
    ] as string[];

    if (targetIds.length === 0) {
      return badRequest("Chưa chọn đơn hàng");
    }
    if (targetIds.length > 500) {
      return badRequest("Quá nhiều đơn hàng trong một lần cập nhật.");
    }

    // Whitelist chong mass assignment. totalAmount/codAmount/isPaid
    // client gui len bi bo qua hoan toan — server tu tinh lai o duoi.
    const patch: Record<string, any> = {};
    for (const key of Object.keys(body)) {
      if (ALLOWED_UPDATE_FIELDS.has(key)) patch[key] = body[key];
    }
    const clientSentDerivedTotals =
      body.totalAmount !== undefined || body.codAmount !== undefined || body.isPaid !== undefined;

    // Validate truong enum/so/chuoi truoc khi cham DB.
    if (
      patch.status !== undefined &&
      !(ORDER_STATUSES as readonly string[]).includes(patch.status)
    ) {
      return badRequest("Trạng thái đơn không hợp lệ.");
    }
    if (
      patch.paymentMethod !== undefined &&
      !(PAYMENT_METHODS as readonly string[]).includes(patch.paymentMethod)
    ) {
      return badRequest("Phương thức thanh toán không hợp lệ.");
    }
    const carrierValue = patch.carrierProvider !== undefined ? patch.carrierProvider : patch.carrier;
    if (
      carrierValue !== undefined &&
      carrierValue !== "" &&
      carrierValue !== null &&
      !(CARRIER_PROVIDERS as readonly string[]).includes(carrierValue)
    ) {
      return badRequest("Hãng vận chuyển không hợp lệ.");
    }
    for (const key of [
      "customerName",
      "customerPhone",
      "customerAddress",
      "fullAddress",
      "province",
      "district",
      "ward",
      "detailAddress",
      "receiverName",
      "receiverPhone",
      "carrierNote",
      "printNote",
      "internalNote",
      "assignedSale",
      "warehouseId",
    ]) {
      const nullable = ["receiverName", "receiverPhone", "carrierNote", "printNote", "internalNote", "assignedSale"].includes(key);
      if (
        patch[key] !== undefined &&
        ((patch[key] === null && !nullable) ||
          (patch[key] !== null && typeof patch[key] !== "string"))
      ) {
        return badRequest(`Giá trị ${key} không hợp lệ.`);
      }
    }
    const moneyPatch: Record<string, number> = {};
    for (const key of ["shippingFee", "discount", "surcharge", "transferAmount"]) {
      if (patch[key] === undefined) continue;
      const parsed = parseMoneyField(patch[key]);
      if (parsed === null) return badRequest(`Giá trị ${key} không hợp lệ.`);
      moneyPatch[key] = parsed;
    }
    if (patch.isFreeShipping !== undefined && typeof patch.isFreeShipping !== "boolean") {
      return badRequest("Giá trị isFreeShipping không hợp lệ.");
    }

    let normalizedItems: NormalizedOrderItem[] | null = null;
    if (patch.items !== undefined) {
      const normalized = normalizeOrderItems(patch.items);
      if (!normalized.ok) return badRequest(normalized.error);
      normalizedItems = normalized.items;
    }

    const prisma = getPrisma();
    if (normalizedItems) {
      const catalogError = await validateItemsAgainstCatalog(prisma, normalizedItems);
      if (catalogError) return badRequest(catalogError);
    }
    if (patch.warehouseId) {
      const warehouse = await prisma.warehouse.findUnique({
        where: { id: patch.warehouseId },
        select: { id: true },
      });
      if (!warehouse) return badRequest("Kho hàng không tồn tại.");
    }

    // Chi doc cac don can sua (kem items) — select hep, khong keo
    // customer/channel/warehouse relations. Map qua toOrder de giu
    // dung shape cu (province/district/ward/detailAddress) ma
    // validateOrderForCarrier va logic duoi day van dung.
    const targetRows = await prisma.order.findMany({
      where: { id: { in: targetIds } },
      include: { items: true },
      orderBy: { createdAt: "desc" },
    });
    const currentOrders: ReturnType<typeof toOrder>[] = targetRows.map((r: any) => toOrder(r));
    const isPush = !!body.carrier;
    const pushed: Array<{ orderId: string; code: string }> = [];
    const blocked: Array<{
      orderId: string;
      code: string;
      missing: string[];
      missingLabels: string[];
    }> = [];
    const orderCodeOf = (o: any) => o.code || o.orderCode || o.id;

    // Dia chi chuan hoa theo tung don (nguon duy nhat) — tinh truoc de
    // gate day DVVC kiem tra trang thai SAU patch, khong phai truoc.
    const addressByOrderId = new Map<string, ReturnType<typeof normalizeAddressPatch>>();
    for (const o of currentOrders) {
      addressByOrderId.set(
        o.id,
        hasAddressPatch(patch)
          ? normalizeAddressPatch(o, patch, parseVietnameseAddress)
          : null
      );
    }

    // Day don sang DVVC: chi day don du SDT + dia chi + san pham (theo
    // du lieu sau patch neu patch co sua cac truong do).
    if (isPush) {
      for (const o of currentOrders) {
        const address = addressByOrderId.get(o.id);
        const merged = {
          ...o,
          customerPhone:
            patch.customerPhone !== undefined ? patch.customerPhone.trim() : o.customerPhone,
          receiverPhone:
            patch.receiverPhone !== undefined ? patch.receiverPhone : o.receiverPhone,
          items: normalizedItems ?? o.items,
          ...(address
            ? {
                province: address.shippingProvince,
                district: address.shippingDistrict,
                ward: address.shippingWard,
                detailAddress: address.shippingAddress,
                fullAddress: address.fullAddress,
                customerAddress: address.customerAddress || undefined,
              }
            : {}),
        };
        const check = validateOrderForCarrier(merged);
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
      (o) => !blocked.some((b) => b.orderId === o.id)
    );
    const updatedSummaries: Array<{
      orderId: string;
      code: string;
      subtotal: number;
      totalAmount: number;
      codAmount: number;
      isPaid: boolean;
    }> = [];

    // Cap nhat tung don trong 1 transaction chung (doi trang thai + hoan/tru kho).
    await prisma.$transaction(async (tx: any) => {
      for (const o of toUpdate) {
        const oldStatus = o.status;
        const newStatus = patch.status as OrderStatus | undefined;

        if (newStatus && newStatus !== oldStatus) {
          if (!CANCELLED_OR_RETURNED.has(oldStatus) && CANCELLED_OR_RETURNED.has(newStatus)) {
            await restoreInventoryTx(tx, o.items, o.warehouseId);
          } else if (CANCELLED_OR_RETURNED.has(oldStatus) && !CANCELLED_OR_RETURNED.has(newStatus)) {
            await deductInventoryTx(tx, o.items, o.warehouseId);
          }
        }

        const data: any = {};
        if (patch.status !== undefined) data.status = patch.status;
        if (carrierValue !== undefined) {
          // "" cung coi nhu xoa hang (ve null) — client gui "" khi muon
          // de trong cot VC; Prisma enum khong nhan "" nen phai doi null.
          // bulkPushToCarrier gui "carrier" thay vi "carrierProvider".
          data.carrierProvider = carrierValue || null;
        }
        if (patch.customerName !== undefined) data.customerName = patch.customerName.trim();
        if (patch.customerPhone !== undefined) data.customerPhone = patch.customerPhone.trim();
        if (patch.receiverName !== undefined)
          data.receiverName = patch.receiverName?.trim() || null;
        if (patch.receiverPhone !== undefined)
          data.receiverPhone = patch.receiverPhone?.trim() || null;
        if (patch.carrierNote !== undefined) data.carrierNote = patch.carrierNote || null;
        const address = addressByOrderId.get(o.id);
        if (address) {
          data.shippingProvince = address.shippingProvince;
          data.shippingDistrict = address.shippingDistrict;
          data.shippingWard = address.shippingWard;
          data.shippingAddress = address.shippingAddress;
          data.fullAddress = address.fullAddress;
          data.customerAddress = address.customerAddress;
        }
        if (patch.printNote !== undefined) data.printNote = patch.printNote;
        if (patch.internalNote !== undefined) {
          data.internalNote = sanitizeInternalNote(
            typeof patch.internalNote === "string" ? patch.internalNote : null
          );
          const inferredSource = creationSourceFromSystemNote(patch.internalNote);
          if (inferredSource && !o.creationSource) data.creationSource = inferredSource;
        }
        if (patch.paymentMethod !== undefined) data.paymentMethod = patch.paymentMethod;
        if (patch.assignedSale !== undefined) data.assignedSaleName = patch.assignedSale;
        if (patch.warehouseId !== undefined) data.warehouseId = patch.warehouseId;

        // items: thay toan bo chi tiet don (chi khi body gui items, da
        // validate + doi chieu danh muc o tren).
        if (normalizedItems) {
          // Thay mon phai hoan kho mon cu + tru kho mon moi. Neu trang
          // thai cuoi la huy/hoan thi nhanh doi trang thai o tren da
          // hoan kho, khong dieu chinh them de tranh hoan 2 lan.
          const finalStatus = newStatus || oldStatus;
          const shouldAdjustItemInventory = !CANCELLED_OR_RETURNED.has(finalStatus);
          if (shouldAdjustItemInventory && o.items.length > 0) {
            await restoreInventoryTx(tx, o.items, o.warehouseId);
          }
          await tx.orderItem.deleteMany({ where: { orderId: o.id } });
          if (normalizedItems.length > 0) {
            await tx.orderItem.createMany({
              data: normalizedItems.map((it) => ({
                orderId: o.id,
                productId: it.productId,
                variantId: it.variantId,
                productName: it.productName,
                sku: it.sku,
                quantity: it.quantity,
                unitPrice: it.unitPrice,
                discount: it.discount,
                totalPrice: it.totalPrice,
                weightGrams: it.weightGrams,
              })),
            });
          }
          if (shouldAdjustItemInventory && normalizedItems.length > 0) {
            await deductInventoryTx(tx, normalizedItems, patch.warehouseId || o.warehouseId);
          }
        }

        // Tien: server tu tinh lai khi bat ky dau vao tai chinh nao
        // thay doi, hoac khi client co gui tong/COD/isPaid (gia tri
        // client bi bo qua, ghi de bang so server tinh tu du lieu that).
        const hasFinancialPatch =
          normalizedItems !== null ||
          moneyPatch.shippingFee !== undefined ||
          moneyPatch.discount !== undefined ||
          moneyPatch.surcharge !== undefined ||
          moneyPatch.transferAmount !== undefined ||
          patch.isFreeShipping !== undefined ||
          clientSentDerivedTotals;
        let financials: ReturnType<typeof computeOrderFinancials> | null = null;
        if (hasFinancialPatch) {
          let transferAmountValue =
            moneyPatch.transferAmount !== undefined
              ? moneyPatch.transferAmount
              : Number(o.transferAmount) || 0;
          // Don cu chi co isPaid, chua co transferAmount: coi nhu da
          // chuyen khoan du tong cu, nhung neu tong moi tang thi phan
          // chenh lech thanh COD con lai thay vi tu coi la da tra du.
          if (
            moneyPatch.transferAmount === undefined &&
            transferAmountValue === 0 &&
            o.isPaid &&
            Number(o.totalAmount) > 0
          ) {
            transferAmountValue = Number(o.totalAmount) || 0;
          }
          financials = computeOrderFinancials({
            items: normalizedItems,
            currentSubtotal: Number(o.subtotal) || 0,
            shippingFee:
              moneyPatch.shippingFee !== undefined
                ? moneyPatch.shippingFee
                : Number(o.shippingFee) || 0,
            discount:
              moneyPatch.discount !== undefined ? moneyPatch.discount : Number(o.discount) || 0,
            surcharge:
              moneyPatch.surcharge !== undefined
                ? moneyPatch.surcharge
                : Number(o.surcharge) || 0,
            transferAmount: transferAmountValue,
            isFreeShipping:
              patch.isFreeShipping !== undefined ? patch.isFreeShipping : !!o.isFreeShipping,
          });
          data.subtotal = financials.subtotal;
          data.shippingFee = financials.shippingFee;
          data.discount = financials.discount;
          data.surcharge = financials.surcharge;
          data.transferAmount = financials.transferAmount;
          data.isFreeShipping = financials.isFreeShipping;
          data.totalAmount = financials.totalAmount;
          data.codAmount = financials.codAmount;
          data.isPaid = financials.isPaid;
        }
        if (Object.keys(data).length > 0) {
          await tx.order.update({ where: { id: o.id }, data });
        }
        updatedSummaries.push({
          orderId: o.id,
          code: orderCodeOf(o),
          subtotal: financials ? financials.subtotal : Number(o.subtotal) || 0,
          totalAmount: financials ? financials.totalAmount : Number(o.totalAmount) || 0,
          codAmount: financials ? financials.codAmount : Number(o.codAmount) || 0,
          isPaid: financials ? financials.isPaid : !!o.isPaid,
        });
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
      return NextResponse.json({
        success: true,
        count: pushed.length,
        pushed,
        blocked,
        updated: updatedSummaries,
      });
    }
    return NextResponse.json({
      success: true,
      count: toUpdate.length,
      updated: updatedSummaries,
    });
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
