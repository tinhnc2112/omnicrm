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
import {
  encodeOrdersCursor,
  ordersCursorWhere,
  type OrdersQuery,
} from "./orderApi";
import { planProductWrite, type ExistingProductRow } from "./productDiff";
import { getOrdersForLabels as queryOrdersForLabels } from "./spxLabelQueries";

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
const PRODUCT_INCLUDE = { variants: true, inventories: true } as const;

export async function getProducts(): Promise<Product[]> {
  const prisma = getPrisma();
  const [rows, warehouses] = await Promise.all([
    prisma.product.findMany({
      include: PRODUCT_INCLUDE,
      orderBy: { createdAt: "desc" },
    }),
    prisma.warehouse.findMany({ select: { id: true, name: true } }),
  ]);
  const whName = new Map<string, string>(warehouses.map((w: any) => [w.id, w.name]));
  return rows.map((p: any) => toProduct(p, p.variants, p.inventories, whName));
}

/** Chi doc 1 san pham (kem bien the/ton kho) — duong PUT/DELETE khong
    con tai toan bo danh muc de tim 1 dong. */
export async function getProductById(id: string): Promise<Product | null> {
  const prisma = getPrisma();
  const row = await prisma.product.findUnique({
    where: { id },
    include: PRODUCT_INCLUDE,
  });
  if (!row) return null;
  const warehouseIds = [...new Set(row.inventories.map((inv: any) => inv.warehouseId))];
  const warehouses = warehouseIds.length
    ? await prisma.warehouse.findMany({
        where: { id: { in: warehouseIds } },
        select: { id: true, name: true },
      })
    : [];
  const whName = new Map<string, string>(warehouses.map((w: any) => [w.id, w.name]));
  return toProduct(row, row.variants, row.inventories, whName);
}

/** Chi doc san pham cua cac mon trong 1 don (theo productId/sku) —
    duong SPX tinh can nang khong con tai toan bo danh muc moi action. */
export async function getProductsForOrderItems(
  items: { productId?: string; sku?: string }[]
) {
  const prisma = getPrisma();
  const productIds = [...new Set(items.map((it) => it.productId).filter(Boolean))] as string[];
  const skus = [...new Set(items.map((it) => it.sku).filter(Boolean))] as string[];
  if (productIds.length === 0 && skus.length === 0) return [];
  return prisma.product.findMany({
    where: {
      OR: [
        ...(productIds.length ? [{ id: { in: productIds } }] : []),
        ...(skus.length ? [{ sku: { in: skus } }] : []),
      ],
    },
    select: {
      id: true,
      name: true,
      sku: true,
      weightGrams: true,
      variants: { select: { id: true, sku: true, weightGrams: true } },
    },
  });
}

export interface SaveProductStats {
  productsWritten: number;
  variantsWritten: number;
  variantsDeleted: number;
  inventoriesWritten: number;
  inventoriesDeleted: number;
  productsDeleted: number;
}

const LEGACY_WAREHOUSE_IDS = new Set(["wh_default", "wh_kinh_mon"]);

/**
 * Thuc thi ke hoach diff cho cac san pham trong 1 transaction. Doc gom:
 * 1 query san pham (kem bien the/ton kho) cho cac id can luu + 1 query
 * kho. Ghi: chi dong thay doi (planProductWrite). `deleteMissing` chi
 * dung cho saveProducts toan danh sach (giu semantics cu: san pham
 * khong con trong danh sach thi xoa); luu 1 san pham khong bao gio
 * dong den san pham khac.
 */
async function saveProductsTx(
  products: Product[],
  deleteMissing: boolean
): Promise<SaveProductStats> {
  const prisma = getPrisma();
  const stats: SaveProductStats = {
    productsWritten: 0,
    variantsWritten: 0,
    variantsDeleted: 0,
    inventoriesWritten: 0,
    inventoriesDeleted: 0,
    productsDeleted: 0,
  };
  const ids = products.map((p) => p.id);
  await prisma.$transaction(async (tx: any) => {
    const [existingRows, warehouses] = await Promise.all([
      ids.length
        ? tx.product.findMany({ where: { id: { in: ids } }, include: PRODUCT_INCLUDE })
        : Promise.resolve([]),
      tx.warehouse.findMany({
        select: { id: true, isDefault: true },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    const existingById = new Map(existingRows.map((r: any) => [r.id, r]));
    const warehouseIds = new Set(warehouses.map((w: any) => w.id));
    const defaultWarehouseId =
      warehouses.find((w: any) => w.isDefault)?.id || warehouses[0]?.id || null;
    const resolveWarehouseId = (wanted?: string | null): string | null => {
      if (wanted && !LEGACY_WAREHOUSE_IDS.has(wanted) && warehouseIds.has(wanted)) {
        return wanted;
      }
      return defaultWarehouseId;
    };

    for (const p of products) {
      const plan = planProductWrite(
        p,
        (existingById.get(p.id) ?? null) as ExistingProductRow | null,
        resolveWarehouseId((p as any).warehouseId),
        (wanted) => resolveWarehouseId(wanted)
      );
      if (plan.productData) {
        if (plan.productIsNew) {
          await tx.product.create({ data: { id: p.id, ...plan.productData } });
        } else {
          await tx.product.update({ where: { id: p.id }, data: plan.productData });
        }
        stats.productsWritten++;
      }
      for (const variant of plan.variantUpserts) {
        if (variant.isNew) {
          await tx.productVariant.create({ data: { id: variant.id, ...variant.data } });
        } else {
          await tx.productVariant.update({ where: { id: variant.id }, data: variant.data });
        }
        stats.variantsWritten++;
      }
      if (plan.inventoryDeleteIds.length > 0) {
        await tx.productInventory.deleteMany({
          where: { id: { in: plan.inventoryDeleteIds } },
        });
        stats.inventoriesDeleted += plan.inventoryDeleteIds.length;
      }
      for (const inv of plan.inventoryUpserts) {
        if (inv.existingId) {
          await tx.productInventory.update({
            where: { id: inv.existingId },
            data: { physicalStock: inv.physicalStock, availableStock: inv.availableStock },
          });
        } else if (inv.variantId) {
          await tx.productInventory.upsert({
            where: {
              warehouseId_productId_variantId: {
                warehouseId: inv.warehouseId,
                productId: p.id,
                variantId: inv.variantId,
              },
            },
            create: {
              warehouseId: inv.warehouseId,
              productId: p.id,
              variantId: inv.variantId,
              physicalStock: inv.physicalStock,
              availableStock: inv.availableStock,
            },
            update: { physicalStock: inv.physicalStock, availableStock: inv.availableStock },
          });
        } else {
          // Prisma khong cho variantId null trong where khoa duy nhat
          // cua upsert — tim truoc roi update/create nhu ban cu.
          const current = await tx.productInventory.findFirst({
            where: { warehouseId: inv.warehouseId, productId: p.id, variantId: null },
            select: { id: true },
          });
          if (current) {
            await tx.productInventory.update({
              where: { id: current.id },
              data: { physicalStock: inv.physicalStock, availableStock: inv.availableStock },
            });
          } else {
            await tx.productInventory.create({
              data: {
                warehouseId: inv.warehouseId,
                productId: p.id,
                variantId: null,
                physicalStock: inv.physicalStock,
                availableStock: inv.availableStock,
              },
            });
          }
        }
        stats.inventoriesWritten++;
      }
      for (const variantId of plan.variantDeleteIds) {
        await tx.productVariant.delete({ where: { id: variantId } });
        stats.variantsDeleted++;
      }
    }

    if (deleteMissing) {
      const all = await tx.product.findMany({ select: { id: true } });
      const keep = new Set(ids);
      for (const row of all) {
        if (!keep.has(row.id)) {
          await tx.product.delete({ where: { id: row.id } });
          stats.productsDeleted++;
        }
      }
    }
  }, DATA_TX_OPTS);
  return stats;
}

/** Luu dung 1 san pham (tao/sua): chi ghi product/variants/inventories
    lien quan va chi phan thay doi. */
export async function saveProduct(product: Product): Promise<SaveProductStats> {
  return saveProductsTx([product], false);
}

/**
 * Luu toan bo danh sach (tuong thich cu): van xoa san pham khong con
 * trong danh sach, nhung server diff va chi ghi dong thay doi thay vi
 * upsert lai moi san pham/bien the/ton kho.
 */
export async function saveProducts(products: Product[]): Promise<SaveProductStats> {
  return saveProductsTx(products, true);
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
        ...(variants.length > 0 ? [{ variantId: { in: variants.map((v: { id: string }) => v.id) } }] : []),
      ],
    },
    select: { orderId: true },
  });
  const total = new Set(refs.map((r: { orderId: string }) => r.orderId)).size;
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
// Select hep dung cac truong toOrder can. Truoc day include customer/
// channel/warehouse keo ca Channel.accessToken vao bo nho moi lan doc
// don (khong serialize ra JSON nhung thua + rui ro lo qua log).
export const ORDER_SELECT = {
  id: true,
  code: true,
  customerId: true,
  channelId: true,
  warehouseId: true,
  assignedSaleName: true,
  status: true,
  paymentMethod: true,
  isFreeShipping: true,
  isPaid: true,
  transferAmount: true,
  surcharge: true,
  creationSource: true,
  subtotal: true,
  shippingFee: true,
  discount: true,
  totalAmount: true,
  codAmount: true,
  customerName: true,
  customerPhone: true,
  shippingProvince: true,
  shippingDistrict: true,
  shippingWard: true,
  shippingAddress: true,
  fullAddress: true,
  internalNote: true,
  printNote: true,
  carrierProvider: true,
  carrierTrackingCode: true,
  carrierFee: true,
  carrierNote: true,
  spxTrackingLink: true,
  spxStatus: true,
  spxStatusText: true,
  tags: true,
  pageId: true,
  pageName: true,
  customerAddress: true,
  receiverName: true,
  receiverPhone: true,
  reconciled: true,
  reconciledAt: true,
  createdAt: true,
  updatedAt: true,
  items: {
    select: {
      id: true,
      productId: true,
      variantId: true,
      productName: true,
      sku: true,
      quantity: true,
      unitPrice: true,
      discount: true,
      totalPrice: true,
      weightGrams: true,
    },
  },
  customer: {
    select: { name: true, phone: true, avatar: true, email: true, gender: true, dob: true },
  },
  channel: { select: { name: true } },
  warehouse: { select: { name: true } },
} as const;

export async function getOrders(): Promise<Order[]> {
  const prisma = getPrisma();
  const rows = await prisma.order.findMany({
    select: ORDER_SELECT,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return rows.map((o: any) => toOrder(o));
}

export interface OrdersPageResult {
  orders: Order[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  nextCursor: string | null;
  countsByStatus: Record<string, number>;
  summary: {
    orderCount: number;
    subtotal: number;
    shippingFee: number;
    discount: number;
    surcharge: number;
    transferAmount: number;
    totalAmount: number;
    codAmount: number;
    itemQuantity: number;
  };
}

function decimalToNumber(v: unknown): number {
  if (v === null || v === undefined) return 0;
  if (typeof v === "object" && "toNumber" in (v as Record<string, unknown>)) {
    const fn = (v as { toNumber?: unknown }).toNumber;
    if (typeof fn === "function") return (fn as () => number).call(v);
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Doc don phan trang/loc/tim kiem phia server (contract GET
 * /api/orders co tham so). 4 query song song, khong N+1: trang don
 * (select hep, lay thua 1 dong de biet nextCursor), dem tong theo loc,
 * dem theo trang thai (loc khong kem status, cho tab), tong hop tien
 * + so luong mon theo loc. Khong tham so loc thi route van dung
 * getOrders() toan bo nhu cu de UI hien tai khong vo.
 */
export async function getOrdersPage(query: OrdersQuery): Promise<OrdersPageResult> {
  const prisma = getPrisma();
  const pageWhere = ordersCursorWhere(query.where, query.cursor);
  const [rows, total, statusGroups, aggregate, itemAggregate] = await Promise.all([
    prisma.order.findMany({
      where: pageWhere as any,
      select: ORDER_SELECT,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(query.cursor ? {} : { skip: (query.page - 1) * query.pageSize }),
      take: query.pageSize + 1,
    }),
    prisma.order.count({ where: query.where as any }),
    prisma.order.groupBy({
      by: ["status"],
      where: query.whereWithoutStatus as any,
      _count: { _all: true },
    }),
    prisma.order.aggregate({
      where: query.where as any,
      _sum: {
        subtotal: true,
        shippingFee: true,
        discount: true,
        surcharge: true,
        transferAmount: true,
        totalAmount: true,
        codAmount: true,
      },
    }),
    prisma.orderItem.aggregate({
      where: { order: query.where as any },
      _sum: { quantity: true },
    }),
  ]);
  const hasMore = rows.length > query.pageSize;
  const pageRows = hasMore ? rows.slice(0, query.pageSize) : rows;
  const last = pageRows[pageRows.length - 1];
  const countsByStatus: Record<string, number> = {};
  for (const group of statusGroups as any[]) {
    countsByStatus[group.status] = group._count?._all ?? 0;
  }
  const sums = (aggregate as any)._sum || {};
  return {
    orders: pageRows.map((o: any) => toOrder(o)),
    total,
    page: query.cursor ? 1 : query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    nextCursor:
      hasMore && last ? encodeOrdersCursor(new Date(last.createdAt), last.id) : null,
    countsByStatus,
    summary: {
      orderCount: total,
      subtotal: decimalToNumber(sums.subtotal),
      shippingFee: decimalToNumber(sums.shippingFee),
      discount: decimalToNumber(sums.discount),
      surcharge: decimalToNumber(sums.surcharge),
      transferAmount: decimalToNumber(sums.transferAmount),
      totalAmount: decimalToNumber(sums.totalAmount),
      codAmount: decimalToNumber(sums.codAmount),
      itemQuantity: (itemAggregate as any)._sum?.quantity ?? 0,
    },
  };
}

// Nhan van don SPX: doc dung cac don can in + san pham cua cac mon
// trong do (xem spxLabelQueries.ts).
export type { LabelOrderRow, LabelProductRow } from "./spxLabelQueries";
export async function getOrdersForLabels(orderIds: string[]) {
  return queryOrdersForLabels(orderIds, getPrisma() as any);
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
  if ((o.items || []).length > 0) {
    await tx.orderItem.createMany({
      data: (o.items || []).map((it) => ({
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
      })),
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
