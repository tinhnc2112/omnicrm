// Lop du lieu kho/san pham/don/kenh — GĐ2 Neon (Prisma).
// Giu nguyen ten ham + shape tra ve (kieu JSON cu) de route khoi sua,
// chi doi ruot tu doc/ghi file JSON sang Prisma. Tat ca ham gio la async.
// Luu y: kieu JSON Channel KHONG co accessToken — saveChannels KHONG BAO
// GIO ghi de accessToken da luu (chi cap nhat cac truong hien thi).
import { Channel, Order, Product, Warehouse } from "@/types";
import { getPrisma } from "./prisma";
import { toChannel, toOrder, toProduct, toWarehouse } from "./mappers";
import {
  creationSourceFromSystemNote,
  sanitizeInternalNote,
} from "./orderPayment";

// Giao dich ghi lai TOAN BO danh sach (upsert + deleteMany + tao lai tung
// dong) co the vuot qua timeout mac dinh 5s cua Prisma khi danh sach lon
// (don ~40+ thi saveOrders vuot 5s) — chet giua chung voi loi
// "Transaction not found" (gap khi day don SPX: saveOrders chay sau khi
// tao van don that, van don da co tren SPX nhung ma khong luu duoc vao
// DB). Cung gia tri nhu ORDER_TX_OPTS trong src/app/api/orders/route.ts.
const DATA_TX_OPTS = { maxWait: 15000, timeout: 60000 };

function platformToChannelType(p: string): "FACEBOOK_PAGE" | "ZALO_PERSONAL" {
  return p === "ZALO" ? "ZALO_PERSONAL" : "FACEBOOK_PAGE";
}

// ---------------------------------------------------------------------------
// 1. KHO HANG
// ---------------------------------------------------------------------------
export async function getWarehouses(): Promise<Warehouse[]> {
  const prisma = getPrisma();
  let rows = await prisma.warehouse.findMany({ orderBy: { createdAt: "asc" } });
  // Tu chuan hoa kho mac dinh: dung 1 kho, uu tien kho mac dinh cu nhat;
  // neu kho mac dinh da bi xoa/khong con thi kho con lai cu nhat len thay.
  if (rows.length > 0) {
    const defaults = rows.filter((w: any) => w.isDefault);
    const chosen = defaults[0] || rows[0];
    if (defaults.length !== 1 || defaults[0]?.id !== chosen.id) {
      await prisma.$transaction([
        prisma.warehouse.updateMany({ where: { id: { not: chosen.id } }, data: { isDefault: false } }),
        prisma.warehouse.update({ where: { id: chosen.id }, data: { isDefault: true } }),
      ]);
      rows = rows.map((w: any) => ({ ...w, isDefault: w.id === chosen.id }));
    }
  }
  const [invAgg] = await Promise.all([
    prisma.productInventory.groupBy({
      by: ["warehouseId"],
      _sum: { availableStock: true },
      _count: { productId: true },
    }),
  ]);
  // _count.productId dem so dong inventory; dem so san pham rieng bang query rieng neu can.
  // Don gian: totalProducts = so dong inventory (gan dung cho hien thi).
  const totals = new Map(
    invAgg.map((r: any) => [
      r.warehouseId,
      {
        totalProducts: r._count?.productId ?? 0,
        totalStock: r._sum?.availableStock ?? 0,
      },
    ])
  );
  return rows.map((w: any) =>
    toWarehouse(w, totals.get(w.id) || { totalProducts: 0, totalStock: 0 })
  );
}

export async function saveWarehouses(input: Warehouse[]): Promise<void> {
  const prisma = getPrisma();
  const warehouses = input.map((w) => ({ ...w }));
  if (warehouses.length > 0) {
    const chosen = warehouses.find((w) => w.isDefault) || warehouses[0];
    warehouses.forEach((w) => (w.isDefault = w.id === chosen.id));
  }
  const ids = new Set(warehouses.map((w) => w.id));
  await prisma.$transaction(async (tx: any) => {
    for (const w of warehouses) {
      await tx.warehouse.upsert({
        where: { id: w.id },
        create: {
          id: w.id,
          name: w.name,
          code: (w.code || w.name.slice(0, 3)).toUpperCase(),
          phone: w.phone || "",
          province: w.province || "",
          district: w.district || "",
          ward: w.ward || "",
          detailAddress: w.address || "",
          isDefault: !!w.isDefault,
          isActive: w.isActive !== false,
        },
        update: {
          name: w.name,
          code: (w.code || w.name.slice(0, 3)).toUpperCase(),
          phone: w.phone || "",
          province: w.province || "",
          district: w.district || "",
          ward: w.ward || "",
          detailAddress: w.address || "",
          isDefault: !!w.isDefault,
          isActive: w.isActive !== false,
        },
      });
    }
    // Chi 1 kho mac dinh: neu danh sach co kho mac dinh thi tat cac kho khac.
    if (warehouses.some((w) => w.isDefault)) {
      await tx.warehouse.updateMany({
        where: { id: { notIn: [...ids] }, isDefault: true },
        data: { isDefault: false },
      });
    }
    const existing = await tx.warehouse.findMany({ select: { id: true } });
    for (const row of existing) {
      if (!ids.has(row.id)) {
        // Kho co ton kho/don thi FK chan xoa — de loi noi ro len route.
        await tx.warehouse.delete({ where: { id: row.id } });
      }
    }
  }, DATA_TX_OPTS);
}

// ---------------------------------------------------------------------------
// 2. SAN PHAM (kem bien the + ton kho)
// ---------------------------------------------------------------------------
export async function getProducts(): Promise<Product[]> {
  const prisma = getPrisma();
  const [rows, warehouses] = await Promise.all([
    prisma.product.findMany({
      include: { variants: true, inventories: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.warehouse.findMany({ select: { id: true, name: true } }),
  ]);
  const whName = new Map(warehouses.map((w: any) => [w.id, w.name]));
  return rows.map((p: any) => toProduct(p, p.variants, p.inventories, whName));
}

export async function saveProducts(products: Product[]): Promise<void> {
  const prisma = getPrisma();
  const ids = new Set(products.map((p) => p.id));
  await prisma.$transaction(async (tx: any) => {
    const LEGACY_WH = new Set(["wh_default", "wh_kinh_mon"]);
    const defaultWh = await tx.warehouse.findFirst({
      where: { isDefault: true },
      select: { id: true },
    });
    const firstWh = await tx.warehouse.findFirst({ select: { id: true } });
    const resolveWh = async (wanted?: string | null): Promise<string | null> => {
      if (wanted && !LEGACY_WH.has(wanted)) {
        const found = await tx.warehouse.findUnique({
          where: { id: wanted },
          select: { id: true },
        });
        if (found) return found.id;
      }
      return defaultWh?.id || firstWh?.id || null;
    };
    for (const p of products) {
      const whId = await resolveWh((p as any).warehouseId);
      await tx.product.upsert({
        where: { id: p.id },
        create: {
          id: p.id,
          sku: p.sku,
          barcode: p.barcode || null,
          name: p.name,
          category: p.category || null,
          description: p.description || null,
          unit: p.unit || "Hộp",
          weightGrams: p.weightGrams || 0,
          costPrice: p.costPrice ?? 0,
          salePrice: p.basePrice ?? 0,
          isCombo: !!(p as any).isCombo,
          comboItems: (p as any).comboItems || null,
          imageUrl: p.image || null,
          isActive: p.status !== "INACTIVE",
          allowNegativeStock: !!p.allowNegativeStock,
          minStockAlert: p.minStockAlert ?? null,
          shippingStock: p.shippingStock || 0,
        },
        update: {
          sku: p.sku,
          barcode: p.barcode || null,
          name: p.name,
          category: p.category || null,
          description: p.description || null,
          unit: p.unit || "Hộp",
          weightGrams: p.weightGrams || 0,
          costPrice: p.costPrice ?? 0,
          salePrice: p.basePrice ?? 0,
          imageUrl: p.image || null,
          isActive: p.status !== "INACTIVE",
          allowNegativeStock: !!p.allowNegativeStock,
          minStockAlert: p.minStockAlert ?? null,
          shippingStock: p.shippingStock || 0,
        },
      });
      // Bien the: upsert tung bien the, xoa bien the khong con trong danh sach.
      const variantIds = new Set((p.variants || []).map((v) => v.id));
      for (const v of p.variants || []) {
        await tx.productVariant.upsert({
          where: { id: v.id },
          create: {
            id: v.id,
            productId: p.id,
            sku: v.sku,
            name: v.name,
            salePrice: v.price ?? 0,
            costPrice: v.costPrice ?? null,
            weightGrams: v.weightGrams || 0,
          },
          update: {
            sku: v.sku,
            name: v.name,
            salePrice: v.price ?? 0,
            costPrice: v.costPrice ?? null,
            weightGrams: v.weightGrams || 0,
          },
        });
        // Ton kho theo tung kho (uu tien stockByWarehouse, neu khong thi kho cua san pham).
        const perWh: Record<string, number> =
          v.stockByWarehouse && Object.keys(v.stockByWarehouse).length > 0
            ? v.stockByWarehouse
            : whId
              ? { [whId]: v.stock ?? 0 }
              : {};
        for (const [wId, qty] of Object.entries(perWh)) {
          await tx.productInventory.upsert({
            where: {
              warehouseId_productId_variantId: {
                warehouseId: wId,
                productId: p.id,
                variantId: v.id,
              },
            },
            create: {
              warehouseId: wId,
              productId: p.id,
              variantId: v.id,
              physicalStock: qty,
              availableStock: qty,
            },
            update: { physicalStock: qty, availableStock: qty },
          });
        }
      }
      const existingVariants = await tx.productVariant.findMany({
        where: { productId: p.id },
        select: { id: true },
      });
      for (const ev of existingVariants) {
        if (!variantIds.has(ev.id)) {
          await tx.productVariant.delete({ where: { id: ev.id } });
        }
      }
      // Khong bien the: 1 dong ton kho (variantId null) o kho cua san pham.
      // Prisma KHONG cho null trong `where` cua upsert theo khoa duy nhat
      // ("Argument `variantId` must not be null") — loi nay lam MOI lan
      // saveProducts deu 500 khi danh sach co san pham khong bien the
      // (4 san pham placeholder), nen PUT/POST/DELETE san pham deu that bai.
      // Sua bang cach tim truoc roi update/create.
      if (!p.variants || p.variants.length === 0) {
        if (whId) {
          const existingInv = await tx.productInventory.findFirst({
            where: { warehouseId: whId, productId: p.id, variantId: null },
          });
          if (existingInv) {
            await tx.productInventory.update({
              where: { id: existingInv.id },
              data: {
                physicalStock: p.physicalStock ?? 0,
                availableStock: p.availableStock ?? 0,
              },
            });
          } else {
            await tx.productInventory.create({
              data: {
                warehouseId: whId,
                productId: p.id,
                variantId: null,
                physicalStock: p.physicalStock ?? 0,
                availableStock: p.availableStock ?? 0,
              },
            });
          }
        }
      }
    }
    const existing = await tx.product.findMany({ select: { id: true } });
    for (const row of existing) {
      if (!ids.has(row.id)) {
        await tx.product.delete({ where: { id: row.id } });
      }
    }
  }, DATA_TX_OPTS);
}

// Xoa truc tiep 1 san pham (khong qua saveProducts): bien the + ton kho
// cascade theo schema. Chan khi san pham (hoac bien the cua no) da co trong
// don hang — xoa se vi pham FK order_items_productId_fkey va lam mat lich su
// don (loi cu: DELETE tra 500, san pham van con, khong bao ro ly do).
export async function deleteProductById(id: string): Promise<{ ok: boolean; reason?: string }> {
  const prisma = getPrisma();
  const variants = await prisma.productVariant.findMany({
    where: { productId: id },
    select: { id: true },
  });
  // Dem theo DON hang rieng biet (khong dem so dong order item) de cau bao dung.
  const refs = await prisma.orderItem.findMany({
    where: {
      OR: [
        { productId: id },
        ...(variants.length > 0 ? [{ variantId: { in: variants.map((v) => v.id) } }] : []),
      ],
    },
    select: { orderId: true },
  });
  const total = new Set(refs.map((r) => r.orderId)).size;
  if (total > 0) {
    return {
      ok: false,
      reason: `Không xóa được: sản phẩm đã có trong ${total} đơn hàng. Hãy ẩn sản phẩm (đổi trạng thái thành không hoạt động) thay vì xóa để giữ lại lịch sử đơn.`,
    };
  }
  await prisma.product.delete({ where: { id } });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// 3. DON HANG
// ---------------------------------------------------------------------------
export async function getOrders(): Promise<Order[]> {
  const prisma = getPrisma();
  const rows = await prisma.order.findMany({
    include: { items: true, customer: true, channel: true, warehouse: true },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((o: any) => toOrder(o));
}

// Map 1 don JSON sang du lieu ghi DB — dung chung cho saveOrders (ghi
// lai toan bo) va saveOrder (chi ghi 1 don). Khong doi truong nao, khong
// doi gia tri nao; chi tach ra de 2 ham ghi giong het nhau.
function orderToDbData(o: Order): any {
  return {
    code: o.orderCode || o.code || o.id,
    customerId: o.customerId,
    channelId: o.channelId,
    warehouseId: o.warehouseId,
    assignedSaleName: o.assignedSale || null,
    status: o.status,
    paymentMethod: o.paymentMethod === "BANK_TRANSFER" ? "BANK_TRANSFER" : "COD",
    isFreeShipping: !!o.isFreeShipping,
    isPaid: !!o.isPaid,
    transferAmount: o.transferAmount ?? 0,
    surcharge: o.surcharge ?? 0,
    creationSource:
      o.creationSource || creationSourceFromSystemNote(o.internalNote) || null,
    subtotal: o.subtotal ?? 0,
    shippingFee: o.shippingFee ?? 0,
    discount: o.discount ?? 0,
    totalAmount: o.totalAmount ?? 0,
    codAmount: o.codAmount ?? 0,
    customerName: o.customerName || "",
    customerPhone: o.customerPhone || "",
    shippingProvince: o.province || "",
    shippingDistrict: o.district || "",
    shippingWard: o.ward || "",
    shippingAddress: o.detailAddress || o.customerAddress || "",
    fullAddress: o.fullAddress || o.customerAddress || "",
    internalNote: sanitizeInternalNote(o.internalNote),
    printNote: o.printNote || null,
    carrierProvider: o.carrierProvider || null,
    carrierTrackingCode: o.carrierTrackingCode || null,
    carrierFee: o.carrierFee ?? null,
    carrierNote: o.carrierNote || null,
    spxTrackingLink: o.spxTrackingLink || null,
    spxStatus: o.spxStatus ?? null,
    spxStatusText: o.spxStatusText || null,
    tags: o.tags || [],
    pageId: o.pageId || null,
    pageName: o.pageName || null,
    customerAddress: o.customerAddress || null,
    receiverName: o.receiverName || null,
    receiverPhone: o.receiverPhone || null,
    reconciled: !!o.reconciled,
    reconciledAt: o.reconciledAt ? new Date(o.reconciledAt) : null,
  };
}

// Ghi 1 don trong giao dich (upsert + xoa het dong mon cu + tao lai).
// Dung chung cho saveOrders va saveOrder.
async function saveOneOrderTx(tx: any, o: Order): Promise<void> {
  const data = orderToDbData(o);
  await tx.order.upsert({
    where: { id: o.id },
    create: { id: o.id, ...data },
    update: data,
  });
  // Chi tiet don: xoa het roi tao lai theo danh sach (don gian, don it).
  await tx.orderItem.deleteMany({ where: { orderId: o.id } });
  for (const it of o.items || []) {
    await tx.orderItem.create({
      data: {
        id: it.id || undefined,
        orderId: o.id,
        productId: it.productId,
        variantId: it.variantId || null,
        productName: it.productName || "",
        sku: it.sku || "",
        quantity: it.quantity || 1,
        unitPrice: it.unitPrice ?? 0,
        discount: it.discount ?? 0,
        totalPrice: it.totalPrice ?? 0,
        weightGrams: it.weightGrams ?? 0,
      },
    });
  }
}

export async function saveOrders(orders: Order[]): Promise<void> {
  const prisma = getPrisma();
  const ids = new Set(orders.map((o) => o.id));
  await prisma.$transaction(async (tx: any) => {
    for (const o of orders) {
      await saveOneOrderTx(tx, o);
    }
    const existing = await tx.order.findMany({ select: { id: true } });
    for (const row of existing) {
      if (!ids.has(row.id)) {
        await tx.order.delete({ where: { id: row.id } });
      }
    }
  }, DATA_TX_OPTS);
}

// Chi ghi 1 don (khong quet/xoa don khac). Dung cho duong day don SPX:
// sau khi tao van don that chi can luu ma van don cua don do, khong can
// ghi lai toan bo ~40 don (vua cham, vua de vuot timeout giao dich).
// Ket qua luu giong het saveOrders cho don nay, chi nhanh hon.
export async function saveOrder(order: Order): Promise<void> {
  const prisma = getPrisma();
  await prisma.$transaction(async (tx: any) => {
    await saveOneOrderTx(tx, order);
  }, DATA_TX_OPTS);
}

// ---------------------------------------------------------------------------
// 4. KENH / FANPAGE
// ---------------------------------------------------------------------------
export async function getChannels(): Promise<Channel[]> {
  const prisma = getPrisma();
  const [rows, unread] = await Promise.all([
    prisma.channel.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.conversation.groupBy({
      by: ["channelId"],
      _sum: { unreadCount: true },
    }),
  ]);
  const unreadByChannel = new Map(
    unread.map((r: any) => [r.channelId, r._sum?.unreadCount ?? 0])
  );
  return rows.map((c: any) => toChannel(c, unreadByChannel.get(c.id) || 0));
}

export async function saveChannels(channels: Channel[]): Promise<void> {
  const prisma = getPrisma();
  const ids = new Set(channels.map((c) => c.id));
  await prisma.$transaction(async (tx: any) => {
    for (const c of channels) {
      const type = platformToChannelType(c.platform);
      // KHONG ghi de accessToken: kieu JSON khong co truong nay.
      await tx.channel.upsert({
        where: { id: c.id },
        create: {
          id: c.id,
          type,
          name: c.name,
          externalId: c.externalId,
          avatar: c.avatar || "",
          accessToken: "",
          isConnected: c.isConnected !== false,
          isCombined: !!c.isCombined,
          defaultWarehouseId: c.defaultWarehouseId || null,
        },
        update: {
          type,
          name: c.name,
          externalId: c.externalId,
          avatar: c.avatar || "",
          isConnected: c.isConnected !== false,
          isCombined: !!c.isCombined,
          defaultWarehouseId: c.defaultWarehouseId || null,
        },
      });
    }
    const existing = await tx.channel.findMany({ select: { id: true } });
    for (const row of existing) {
      if (!ids.has(row.id)) {
        // Xoa kenh keo theo xoa hoi thoai (Cascade) — chi xoa khi kenh
        // khong con hoi thoai; neu con thi giu lai de khoi mat du lieu.
        const convCount = await tx.conversation.count({
          where: { channelId: row.id },
        });
        if (convCount === 0) {
          await tx.channel.delete({ where: { id: row.id } });
        }
      }
    }
  }, DATA_TX_OPTS);
}
