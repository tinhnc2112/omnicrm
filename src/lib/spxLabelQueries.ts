// Query doc don/san pham cho nhan van don SPX: dung cac don can in +
// san pham cua cac mon trong do (1 + 1 query), khong getOrders()/
// getProducts() toan bang. Tach khoi dataStorage de kiem thu query
// count bang mock khong can Prisma; dataStorage boc them getPrisma().

// ---------------------------------------------------------------------------
// Nhan van don SPX: doc dung cac don can in + san pham cua cac mon trong
// do (1 + 1 query), khong getOrders()/getProducts() toan bang.
// ---------------------------------------------------------------------------
/**
 * Lý do chặn in nhãn, hoặc null nếu in được. Đơn đã hủy/hoàn (theo
 * trạng thái đơn hoặc mã trạng thái SPX 8 = đã hủy, 9/10 = chờ hoàn/đã
 * hoàn) không in nhãn nữa — mã vận đơn không còn hiệu lực.
 */
export function spxLabelBlockReason(order: {
  status?: string | null;
  spxStatus?: number | null;
}): string | null {
  const status = String(order?.status || "").toUpperCase();
  if (status === "CANCELLED" || order?.spxStatus === 8) {
    return "Đơn đã hủy, mã vận đơn đã hủy ở SPX nên không in được nhãn.";
  }
  if (
    status === "RETURNED" ||
    status === "RETURNING" ||
    order?.spxStatus === 9 ||
    order?.spxStatus === 10
  ) {
    return "Đơn đã hoàn/đang hoàn về nên không in được nhãn vận đơn nữa.";
  }
  return null;
}

export type SpxLabelSenderAddressMode = "shop" | "warehouse";

export function normalizeSpxLabelSenderAddressMode(
  value: unknown
): SpxLabelSenderAddressMode {
  return value === "warehouse" ? "warehouse" : "shop";
}

export function warehouseLabelAddress(
  warehouse:
    | {
        detailAddress?: string | null;
        address?: string | null;
        ward?: string | null;
        district?: string | null;
        province?: string | null;
      }
    | null
    | undefined
): string {
  const parts = [
    warehouse?.detailAddress || warehouse?.address,
    warehouse?.ward,
    warehouse?.district,
    warehouse?.province,
  ]
    .map((part) => (part || "").trim())
    .filter(Boolean);
  return [...new Set(parts)].join(", ");
}

export interface LabelOrderRow {
  id: string;
  code: string;
  status: string;
  spxStatus: number | null;
  carrierTrackingCode: string | null;
  customerName: string;
  customerPhone: string;
  receiverName: string | null;
  receiverPhone: string | null;
  shippingProvince: string;
  shippingDistrict: string;
  shippingWard: string;
  shippingAddress: string;
  fullAddress: string;
  customerAddress: string | null;
  warehouseId: string;
  warehouse: {
    id: string;
    name: string;
    code: string;
    phone: string;
    province: string;
    district: string;
    ward: string;
    detailAddress: string;
    isDefault: boolean;
  } | null;
  items: {
    productId: string;
    variantId: string | null;
    productName: string;
    sku: string;
    quantity: number;
    weightGrams: number;
  }[];
}

export interface LabelProductRow {
  id: string;
  name: string;
  sku: string;
  weightGrams: number;
  variants: { id: string; sku: string; weightGrams: number }[];
}

const LABEL_ORDER_SELECT = {
  id: true,
  code: true,
  status: true,
  spxStatus: true,
  carrierTrackingCode: true,
  customerName: true,
  customerPhone: true,
  receiverName: true,
  receiverPhone: true,
  shippingProvince: true,
  shippingDistrict: true,
  shippingWard: true,
  shippingAddress: true,
  fullAddress: true,
  customerAddress: true,
  warehouseId: true,
  warehouse: {
    select: {
      id: true,
      name: true,
      code: true,
      phone: true,
      province: true,
      district: true,
      ward: true,
      detailAddress: true,
      isDefault: true,
    },
  },
  items: {
    select: {
      productId: true,
      variantId: true,
      productName: true,
      sku: true,
      quantity: true,
      weightGrams: true,
    },
  },
} as const;

/** Client toi thieu de kiem thu query count bang mock. */
export interface LabelQueryClient {
  order: {
    findMany(args: Record<string, unknown>): Promise<LabelOrderRow[]>;
  };
  product: {
    findMany(args: Record<string, unknown>): Promise<LabelProductRow[]>;
  };
}

export async function getOrdersForLabels(
  orderIds: string[],
  client: LabelQueryClient
): Promise<{ orders: LabelOrderRow[]; products: LabelProductRow[] }> {
  const prisma = client;
  const uniqueIds = [...new Set(orderIds.filter(Boolean))];
  if (uniqueIds.length === 0) return { orders: [], products: [] };
  const orders = await prisma.order.findMany({
    where: { id: { in: uniqueIds } },
    select: LABEL_ORDER_SELECT,
  });
  const productIds = [
    ...new Set(orders.flatMap((o) => o.items.map((it) => it.productId)).filter(Boolean)),
  ];
  const skus = [
    ...new Set(orders.flatMap((o) => o.items.map((it) => it.sku)).filter(Boolean)),
  ];
  const products =
    productIds.length > 0 || skus.length > 0
      ? await prisma.product.findMany({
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
        })
      : [];
  return { orders, products };
}

