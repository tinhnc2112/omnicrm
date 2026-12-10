// Ke hoach ghi san pham theo diff: so sanh san pham mong muon (shape
// JSON cua app) voi dong DB hien tai, chi sinh thao tac ghi cho phan
// thuc su thay doi. Truoc day moi lan luu 1 san pham deu upsert lai
// TOAN BO danh muc + moi bien the + moi dong ton kho (saveProducts),
// vua cham vua de vuot timeout transaction. Ham thuan de kiem thu
// doc lap; dataStorage chi thuc thi ke hoach trong 1 transaction.

export interface ExistingProductRow {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  category: string | null;
  description: string | null;
  unit: string;
  weightGrams: number;
  costPrice: unknown;
  salePrice: unknown;
  isCombo: boolean;
  comboItems: unknown;
  imageUrl: string | null;
  isActive: boolean;
  allowNegativeStock: boolean;
  minStockAlert: number | null;
  shippingStock: number;
  variants: ExistingVariantRow[];
  inventories: ExistingInventoryRow[];
}

export interface ExistingVariantRow {
  id: string;
  productId: string;
  sku: string;
  name: string;
  salePrice: unknown;
  costPrice: unknown;
  weightGrams: number;
}

export interface ExistingInventoryRow {
  id: string;
  warehouseId: string;
  productId: string;
  variantId: string | null;
  physicalStock: number;
  availableStock: number;
}

export interface DesiredVariant {
  id: string;
  sku: string;
  name: string;
  price?: number;
  costPrice?: number | null;
  weightGrams?: number;
  stock?: number;
  stockByWarehouse?: Record<string, number>;
}

export interface DesiredProduct {
  id: string;
  sku: string;
  barcode?: string | null;
  name: string;
  category?: string | null;
  description?: string | null;
  unit?: string;
  weightGrams?: number;
  costPrice?: number;
  basePrice?: number;
  isCombo?: boolean;
  comboItems?: unknown;
  image?: string | null;
  status?: string;
  allowNegativeStock?: boolean;
  minStockAlert?: number | null;
  shippingStock?: number;
  availableStock?: number;
  physicalStock?: number;
  variants?: DesiredVariant[];
}

export interface ProductWritePlan {
  /** Du lieu tao/cap nhat dong Product; null = khong doi, khong ghi. */
  productData: Record<string, unknown> | null;
  productIsNew: boolean;
  variantUpserts: { id: string; data: Record<string, unknown>; isNew: boolean }[];
  variantDeleteIds: string[];
  inventoryUpserts: {
    warehouseId: string;
    variantId: string | null;
    physicalStock: number;
    availableStock: number;
    existingId: string | null;
  }[];
  inventoryDeleteIds: string[];
}

function num(v: unknown): number {
  if (v === null || v === undefined) return 0;
  if (typeof v === "object" && v !== null && "toNumber" in v) {
    const fn = (v as { toNumber?: unknown }).toNumber;
    if (typeof fn === "function") return (fn as () => number).call(v);
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function productDataOf(
  p: DesiredProduct,
  existing: ExistingProductRow | null
): Record<string, unknown> {
  return {
    sku: p.sku,
    barcode: p.barcode || null,
    name: p.name,
    category: p.category || null,
    description: p.description || null,
    unit: p.unit || "Hộp",
    weightGrams: p.weightGrams || 0,
    costPrice: p.costPrice ?? 0,
    salePrice: p.basePrice ?? 0,
    // Shape JSON khong mang isCombo/comboItems/shippingStock day du:
    // undefined nghia la "khong doi", giu nguyen gia tri DB (ban cu
    // khong ghi de comboItems khi update).
    isCombo: p.isCombo === undefined ? !!existing?.isCombo : !!p.isCombo,
    comboItems: p.comboItems === undefined ? (existing?.comboItems ?? null) : p.comboItems,
    imageUrl: p.image || null,
    isActive: p.status !== "INACTIVE",
    allowNegativeStock: !!p.allowNegativeStock,
    minStockAlert: p.minStockAlert ?? null,
    shippingStock:
      p.shippingStock === undefined ? (existing?.shippingStock ?? 0) : p.shippingStock || 0,
  };
}

function productChanged(existing: ExistingProductRow, data: Record<string, unknown>): boolean {
  return (
    existing.sku !== data.sku ||
    (existing.barcode || null) !== data.barcode ||
    existing.name !== data.name ||
    (existing.category || null) !== data.category ||
    (existing.description || null) !== data.description ||
    existing.unit !== data.unit ||
    existing.weightGrams !== data.weightGrams ||
    num(existing.costPrice) !== num(data.costPrice) ||
    num(existing.salePrice) !== num(data.salePrice) ||
    existing.isCombo !== data.isCombo ||
    !sameJson(existing.comboItems, data.comboItems) ||
    (existing.imageUrl || null) !== data.imageUrl ||
    existing.isActive !== data.isActive ||
    existing.allowNegativeStock !== data.allowNegativeStock ||
    (existing.minStockAlert ?? null) !== (data.minStockAlert ?? null) ||
    existing.shippingStock !== data.shippingStock
  );
}

/**
 * Lap ke hoach ghi cho 1 san pham.
 * - `resolveWarehouseId`: map id kho mong muon (ke ca legacy) sang id
 *   kho that; tra null khi khong xac dinh duoc (bo qua ton kho do).
 * - Ton kho bien the: uu tien stockByWarehouse (chi ghi kho thay doi;
 *   kho bi rut khoi stockByWarehouse thi xoa dong ton kho do — dung
 *   nghia chuyen kho), khong co thi toan bo stock nam o kho cua san
 *   pham va KHONG dong den ton kho cac kho khac.
 * - Khong bien the: 1 dong ton kho variantId null o kho cua san pham.
 */
export function planProductWrite(
  desired: DesiredProduct,
  existing: ExistingProductRow | null,
  productWarehouseId: string | null,
  resolveWarehouseId: (wanted: string) => string | null
): ProductWritePlan {
  const plan: ProductWritePlan = {
    productData: null,
    productIsNew: !existing,
    variantUpserts: [],
    variantDeleteIds: [],
    inventoryUpserts: [],
    inventoryDeleteIds: [],
  };

  const data = productDataOf(desired, existing);
  if (!existing || productChanged(existing, data)) {
    plan.productData = data;
  }

  const existingVariants = new Map((existing?.variants || []).map((v) => [v.id, v]));
  const existingInventories = existing?.inventories || [];
  const inventoryKey = (warehouseId: string, variantId: string | null) =>
    `${warehouseId}__${variantId ?? ""}`;
  const inventoryByKey = new Map(
    existingInventories.map((inv) => [inventoryKey(inv.warehouseId, inv.variantId), inv])
  );

  const desiredVariants = desired.variants || [];
  const desiredVariantIds = new Set(desiredVariants.map((v) => v.id));

  // stock/stockByWarehouse cua client la ton CO THE BAN (available).
  // Phan da giu cho don chua gui (reserved = physical - available) phai
  // duoc giu nguyen khi luu variant: physical moi = available moi +
  // reserved cu, khong reset physical = available lam mat reserved.
  const reservedOf = (inv: ExistingInventoryRow | undefined) =>
    inv ? Math.max(0, inv.physicalStock - inv.availableStock) : 0;
  const planInventory = (
    warehouseId: string,
    variantId: string | null,
    availableStock: number,
    extraReserved = 0
  ) => {
    const current = inventoryByKey.get(inventoryKey(warehouseId, variantId));
    const physicalStock = availableStock + reservedOf(current) + extraReserved;
    if (
      current &&
      current.physicalStock === physicalStock &&
      current.availableStock === availableStock
    ) {
      return;
    }
    plan.inventoryUpserts.push({
      warehouseId,
      variantId,
      physicalStock,
      availableStock,
      existingId: current?.id ?? null,
    });
  };

  for (const v of desiredVariants) {
    const variantData: Record<string, unknown> = {
      productId: desired.id,
      sku: v.sku,
      name: v.name,
      salePrice: v.price ?? 0,
      costPrice: v.costPrice ?? null,
      weightGrams: v.weightGrams || 0,
    };
    const current = existingVariants.get(v.id);
    const changed =
      !current ||
      current.productId !== desired.id ||
      current.sku !== variantData.sku ||
      current.name !== variantData.name ||
      num(current.salePrice) !== num(variantData.salePrice) ||
      (current.costPrice == null ? null : num(current.costPrice)) !==
        (variantData.costPrice == null ? null : num(variantData.costPrice)) ||
      current.weightGrams !== variantData.weightGrams;
    if (changed) {
      plan.variantUpserts.push({ id: v.id, data: variantData, isNew: !current });
    }

    const explicitByWarehouse =
      v.stockByWarehouse && Object.keys(v.stockByWarehouse).length > 0
        ? v.stockByWarehouse
        : null;
    if (explicitByWarehouse) {
      const keptWarehouseIds = new Set<string>();
      const entries = Object.entries(explicitByWarehouse)
        .map(([wantedId, qty]) => ({ warehouseId: resolveWarehouseId(wantedId), qty }))
        .filter((e): e is { warehouseId: string; qty: number } => !!e.warehouseId);
      for (const e of entries) keptWarehouseIds.add(e.warehouseId);
      // Reserved cua cac dong kho bi rut (chuyen kho) chuyen theo sang
      // dong kho dich dau tien, khong bi xoa cung dong cu.
      const removedReserved = existingInventories
        .filter((inv) => inv.variantId === v.id && !keptWarehouseIds.has(inv.warehouseId))
        .reduce((sum, inv) => sum + reservedOf(inv), 0);
      entries.forEach((e, idx) => {
        const stock = Math.trunc(Number(e.qty) || 0);
        planInventory(e.warehouseId, v.id, stock, idx === 0 ? removedReserved : 0);
      });
      // Kho da rut khoi stockByWarehouse: xoa dong ton kho cu de tong
      // ton khop dung phan bo moi (chuyen kho khong de lai ton ao).
      for (const inv of existingInventories) {
        if (inv.variantId === v.id && !keptWarehouseIds.has(inv.warehouseId)) {
          plan.inventoryDeleteIds.push(inv.id);
        }
      }
    } else if (productWarehouseId) {
      const stock = Math.trunc(Number(v.stock) || 0);
      planInventory(productWarehouseId, v.id, stock);
    }
  }

  for (const current of existing?.variants || []) {
    if (!desiredVariantIds.has(current.id)) {
      plan.variantDeleteIds.push(current.id);
    }
  }

  if (desiredVariants.length === 0 && productWarehouseId) {
    const available = Math.trunc(desired.availableStock ?? 0);
    const physical = Math.trunc(desired.physicalStock ?? 0);
    const current = inventoryByKey.get(inventoryKey(productWarehouseId, null));
    // Client thuong gui physical = available (chi sua ton co the ban):
    // giu reserved cu. Chi khi physical > available ro rang moi coi do
    // la reserved mong muon moi.
    const extraReserved =
      physical > available ? Math.max(0, physical - available - reservedOf(current)) : 0;
    planInventory(productWarehouseId, null, available, extraReserved);
  }

  return plan;
}

export function planWriteCount(plan: ProductWritePlan): number {
  return (
    (plan.productData ? 1 : 0) +
    plan.variantUpserts.length +
    plan.variantDeleteIds.length +
    plan.inventoryUpserts.length +
    plan.inventoryDeleteIds.length
  );
}
