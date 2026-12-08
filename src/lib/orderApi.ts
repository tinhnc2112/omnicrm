// Logic thuan cho API don hang (validate mon, tinh tien, chuan hoa dia
// chi, phan trang/tim kiem, tra cuu trung theo SDT). Tach khoi route de
// kiem thu doc lap khong can DB (scripts/order-api.test.mjs) va de POST /
// PATCH dung chung mot nguon su that — tien tong/COD/isPaid LUON do
// server tinh tu mon + phi ship + giam gia + phu thu + chuyen khoan,
// client gui totalAmount/codAmount/isPaid thi bi bo qua.
import { getOrderPaymentSummary } from "./orderPayment";

export const ORDER_STATUSES = [
  "NEW",
  "PENDING_STOCK",
  "CONFIRMED",
  "PACKING",
  "WAITING_SHIPPER",
  "SHIPPED",
  "DELIVERED",
  "PAID",
  "RETURNING",
  "EXCHANGING",
  "PARTIAL_RETURN",
  "RETURNED",
  "CANCELLED",
] as const;
export type OrderStatusValue = (typeof ORDER_STATUSES)[number];

export const PAYMENT_METHODS = ["COD", "BANK_TRANSFER", "ONLINE"] as const;
export const CARRIER_PROVIDERS = ["GHN", "GHTK", "VIETTEL_POST", "SPX", "JT_EXPRESS"] as const;

const MAX_QUANTITY = 9999;
const MAX_MONEY = 1_000_000_000;
const MAX_WEIGHT_GRAMS = 1_000_000;

export interface NormalizedOrderItem {
  id?: string;
  productId: string;
  variantId: string | null;
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  totalPrice: number;
  weightGrams: number;
}

export type NormalizeItemsResult =
  | { ok: true; items: NormalizedOrderItem[] }
  | { ok: false; error: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function moneyValue(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** So tien hop le: huu han, 0..MAX, lam tron dong. null = khong hop le. */
export function parseMoneyField(v: unknown): number | null {
  const n = moneyValue(v);
  if (n === null || n < 0 || n > MAX_MONEY) return null;
  return Math.round(n);
}

function textField(v: unknown, maxLen: number): string {
  return typeof v === "string" ? v.trim().slice(0, maxLen) : "";
}

/**
 * Chuan hoa + validate danh sach mon tu client. Khong con kieu "sai thi
 * tu sua thanh 1": so luong phai la so nguyen >= 1, don gia >= 0 huu
 * han. totalPrice luon tinh lai = unitPrice * quantity (bo qua gia tri
 * client gui). Kiem tra productId/variantId co that va bien the thuoc
 * dung san pham nam o route (can DB) — xem validateItemsAgainstCatalog.
 */
export function normalizeOrderItems(raw: unknown): NormalizeItemsResult {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Danh sách sản phẩm không hợp lệ." };
  }
  if (raw.length > 200) {
    return { ok: false, error: "Đơn hàng có quá nhiều dòng sản phẩm." };
  }
  const items: NormalizedOrderItem[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) {
      return { ok: false, error: "Dòng sản phẩm không hợp lệ." };
    }
    const productName = textField(entry.productName, 300);
    const productId = typeof entry.productId === "string" ? entry.productId.trim() : "";
    if (!productId) {
      return {
        ok: false,
        error: `Dòng sản phẩm "${productName || "không tên"}" thiếu mã sản phẩm, vui lòng chọn lại sản phẩm.`,
      };
    }
    const variantRaw = entry.variantId;
    const variantId =
      variantRaw === null || variantRaw === undefined || variantRaw === ""
        ? null
        : typeof variantRaw === "string"
          ? variantRaw.trim()
          : "";
    if (variantId === "") {
      return { ok: false, error: `Phiên bản của "${productName || productId}" không hợp lệ.` };
    }
    const quantity = moneyValue(entry.quantity);
    if (quantity === null || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      return {
        ok: false,
        error: `Số lượng của "${productName || productId}" phải là số nguyên từ 1 đến ${MAX_QUANTITY}.`,
      };
    }
    const unitPrice = parseMoneyField(entry.unitPrice ?? entry.price);
    if (unitPrice === null) {
      return { ok: false, error: `Đơn giá của "${productName || productId}" không hợp lệ.` };
    }
    const discount = entry.discount === undefined ? 0 : parseMoneyField(entry.discount);
    if (discount === null || discount > unitPrice * quantity) {
      return { ok: false, error: `Giảm giá dòng của "${productName || productId}" không hợp lệ.` };
    }
    const weight = entry.weightGrams === undefined ? 0 : moneyValue(entry.weightGrams);
    if (weight === null || weight < 0 || weight > MAX_WEIGHT_GRAMS) {
      return { ok: false, error: `Khối lượng của "${productName || productId}" không hợp lệ.` };
    }
    items.push({
      id: typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : undefined,
      productId,
      variantId,
      productName,
      sku: textField(entry.sku, 100),
      quantity,
      unitPrice,
      discount,
      totalPrice: unitPrice * quantity,
      weightGrams: Math.round(weight),
    });
  }
  return { ok: true, items };
}

export interface CatalogProductRef {
  id: string;
}
export interface CatalogVariantRef {
  id: string;
  productId: string;
}

/**
 * Kiem tra mon doi chieu danh muc da doc tu DB: san pham phai ton tai,
 * bien the phai ton tai VA thuoc dung san pham cua dong do (truoc day
 * PATCH khong kiem tra gi, POST chi kiem tra ton tai rieng le nen gui
 * variantId cua san pham khac van qua).
 */
export function checkItemsAgainstCatalog(
  items: NormalizedOrderItem[],
  products: CatalogProductRef[],
  variants: CatalogVariantRef[]
): string | null {
  const productIds = new Set(products.map((p) => p.id));
  const variantById = new Map(variants.map((v) => [v.id, v]));
  for (const item of items) {
    if (!productIds.has(item.productId)) {
      return `Sản phẩm "${item.productName || item.productId}" không còn trong danh mục, vui lòng chọn lại sản phẩm.`;
    }
    if (item.variantId) {
      const variant = variantById.get(item.variantId);
      if (!variant) {
        return `Phiên bản "${item.productName || item.variantId}" không còn trong danh mục, vui lòng chọn lại sản phẩm.`;
      }
      if (variant.productId !== item.productId) {
        return `Phiên bản của "${item.productName || item.productId}" không thuộc sản phẩm đã chọn, vui lòng chọn lại sản phẩm.`;
      }
    }
  }
  return null;
}

export interface OrderFinancials {
  subtotal: number;
  shippingFee: number;
  discount: number;
  surcharge: number;
  transferAmount: number;
  isFreeShipping: boolean;
  totalAmount: number;
  codAmount: number;
  isPaid: boolean;
}

/**
 * Tinh tien don phia server. subtotal tu mon (neu gui mon) hoac giu
 * subtotal hien tai. Mien phi ship => shippingFee luu 0. Tong khong am.
 * COD con lai + isPaid suy tu transferAmount (getOrderPaymentSummary).
 */
export function computeOrderFinancials(input: {
  items?: NormalizedOrderItem[] | null;
  currentSubtotal?: number;
  shippingFee: number;
  discount: number;
  surcharge: number;
  transferAmount: number;
  isFreeShipping: boolean;
}): OrderFinancials {
  const subtotal = input.items
    ? input.items.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0)
    : Math.max(0, Math.round(input.currentSubtotal || 0));
  const shippingFee = input.isFreeShipping ? 0 : Math.max(0, Math.round(input.shippingFee || 0));
  const discount = Math.max(0, Math.round(input.discount || 0));
  const surcharge = Math.max(0, Math.round(input.surcharge || 0));
  const transferAmount = Math.max(0, Math.round(input.transferAmount || 0));
  const totalAmount = Math.max(0, subtotal + shippingFee + surcharge - discount);
  const summary = getOrderPaymentSummary({ totalAmount, transferAmount });
  return {
    subtotal,
    shippingFee,
    discount,
    surcharge,
    transferAmount,
    isFreeShipping: input.isFreeShipping,
    totalAmount,
    codAmount: summary.remainingCodAmount,
    isPaid: summary.isPaid,
  };
}

// ---------------------------------------------------------------------------
// Dia chi: mot nguon nhat quan cho customerAddress / shippingAddress /
// fullAddress / province / district / ward.
// ---------------------------------------------------------------------------
export interface ExistingOrderAddress {
  province?: string | null;
  district?: string | null;
  ward?: string | null;
  detailAddress?: string | null;
  customerAddress?: string | null;
  fullAddress?: string | null;
}

export interface AddressPatchInput {
  customerAddress?: unknown;
  fullAddress?: unknown;
  province?: unknown;
  district?: unknown;
  ward?: unknown;
  detailAddress?: unknown;
}

export interface NormalizedAddress {
  shippingProvince: string;
  shippingDistrict: string;
  shippingWard: string;
  shippingAddress: string;
  fullAddress: string;
  customerAddress: string | null;
}

export interface ParsedAddressParts {
  detail: string;
  hamlet?: string;
  ward: string;
  district: string;
  province: string;
}

function composeFullAddress(parts: {
  detail: string;
  ward: string;
  district: string;
  province: string;
}): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of [parts.detail, parts.ward, parts.district, parts.province]) {
    const v = (part || "").trim();
    if (!v) continue;
    const key = v.toLocaleLowerCase("vi-VN");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out.join(", ");
}

const ADDRESS_KEYS = [
  "customerAddress",
  "fullAddress",
  "province",
  "district",
  "ward",
  "detailAddress",
] as const;

export function hasAddressPatch(patch: AddressPatchInput): boolean {
  return ADDRESS_KEYS.some((k) => patch[k] !== undefined);
}

/**
 * Chuan hoa dia chi tu patch + dia chi hien tai cua don. Tra null khi
 * patch khong dong den dia chi.
 *
 * Quy tac nguon duy nhat:
 * 1. Co truong cau truc (province/district/ward/detailAddress) va
 *    detailAddress khong phai la ban sao nguyen van cua chuoi dia chi
 *    day du => cau truc la nguon: ghep voi phan con thieu cua don hien
 *    tai, fullAddress = customerAddress = detail, ward, district,
 *    province; shippingAddress = detail. (POS/modal gui du 4 truong +
 *    customerAddress da ghep san — ket qua khop nhau, khong nhan doi.)
 * 2. Chi co chuoi tho (customerAddress/fullAddress, ke ca truong hop
 *    man sua khach gui detailAddress = nguyen chuoi day du) => chuoi
 *    tho la nguon: tach lai bang parser neu co de dien cau truc; tach
 *    khong duoc thi xoa cau truc cu (tranh tinh/huyen cu tro sai cho
 *    khi khach da doi dia chi), shippingAddress = chuoi tho.
 *    Neu chuoi tho khong doi so voi don hien tai thi giu cau truc cu.
 */
export function normalizeAddressPatch(
  existing: ExistingOrderAddress,
  patch: AddressPatchInput,
  parseAddress?: (text: string) => ParsedAddressParts | null
): NormalizedAddress | null {
  if (!hasAddressPatch(patch)) return null;
  const rawText =
    typeof patch.fullAddress === "string" && patch.fullAddress.trim()
      ? patch.fullAddress.trim()
      : typeof patch.customerAddress === "string"
        ? patch.customerAddress.trim()
        : null;
  const detailPatch =
    typeof patch.detailAddress === "string" ? patch.detailAddress.trim() : undefined;
  const hasAdminPatch =
    patch.province !== undefined || patch.district !== undefined || patch.ward !== undefined;
  // Man sua thong tin khach gui detailAddress = nguyen chuoi dia chi day
  // du (khong phai phan chi tiet) — coi nhu chi gui chuoi tho.
  const detailIsRawCopy =
    detailPatch !== undefined && rawText !== null && detailPatch === rawText && !hasAdminPatch;

  // Truong cau truc gui len nhung rong het (picker chua chon) ma co
  // chuoi tho thi chuoi tho thang — tranh xoa mat dia chi khach gui.
  const structuredHasValue = [patch.province, patch.district, patch.ward, patch.detailAddress].some(
    (v) => typeof v === "string" && v.trim() !== ""
  );
  if (
    (hasAdminPatch || detailPatch !== undefined) &&
    !detailIsRawCopy &&
    (structuredHasValue || !rawText)
  ) {
    const province =
      patch.province !== undefined ? textField(patch.province, 200) : (existing.province || "").trim();
    const district =
      patch.district !== undefined ? textField(patch.district, 200) : (existing.district || "").trim();
    const ward =
      patch.ward !== undefined ? textField(patch.ward, 200) : (existing.ward || "").trim();
    const detail =
      detailPatch !== undefined ? detailPatch : (existing.detailAddress || "").trim();
    const full = composeFullAddress({ detail, ward, district, province });
    return {
      shippingProvince: province,
      shippingDistrict: district,
      shippingWard: ward,
      shippingAddress: detail,
      fullAddress: full,
      customerAddress: full || null,
    };
  }

  const raw = rawText ?? "";
  const unchanged =
    raw !== "" &&
    (raw === (existing.fullAddress || "").trim() ||
      raw === (existing.customerAddress || "").trim());
  if (unchanged) {
    return {
      shippingProvince: (existing.province || "").trim(),
      shippingDistrict: (existing.district || "").trim(),
      shippingWard: (existing.ward || "").trim(),
      shippingAddress: (existing.detailAddress || "").trim(),
      fullAddress: raw,
      customerAddress: raw,
    };
  }
  const parsed = raw && parseAddress ? parseAddress(raw) : null;
  if (parsed && parsed.province) {
    const detail = [parsed.hamlet, parsed.detail]
      .map((p) => (p || "").trim())
      .filter(Boolean)
      .join(", ");
    return {
      shippingProvince: parsed.province.trim(),
      shippingDistrict: parsed.district.trim(),
      shippingWard: parsed.ward.trim(),
      shippingAddress: detail,
      fullAddress: raw,
      customerAddress: raw,
    };
  }
  return {
    shippingProvince: "",
    shippingDistrict: "",
    shippingWard: "",
    shippingAddress: raw,
    fullAddress: raw,
    customerAddress: raw || null,
  };
}

// ---------------------------------------------------------------------------
// GET /api/orders: phan trang / tim kiem / loc phia server.
// ---------------------------------------------------------------------------
export interface OrdersQuery {
  /** true khi co bat ky tham so loc/phan trang nao (khong thi tra toan bo nhu cu). */
  paginated: boolean;
  page: number;
  pageSize: number;
  cursor: { createdAt: Date; id: string } | null;
  where: Record<string, unknown>;
  /** where khong kem loc status — de dem so don theo tung trang thai cho tab loc. */
  whereWithoutStatus: Record<string, unknown>;
  error?: string;
}

export const ORDERS_PAGE_SIZE_DEFAULT = 50;
export const ORDERS_PAGE_SIZE_MAX = 200;

export function encodeOrdersCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify({ c: createdAt.toISOString(), id }), "utf8").toString(
    "base64url"
  );
}

function decodeOrdersCursor(raw: string): { createdAt: Date; id: string } | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (!isRecord(parsed) || typeof parsed.c !== "string" || typeof parsed.id !== "string") {
      return null;
    }
    const createdAt = new Date(parsed.c);
    if (Number.isNaN(createdAt.getTime()) || !parsed.id) return null;
    return { createdAt, id: parsed.id };
  } catch {
    return null;
  }
}

/** "2026-12-08" hieu theo gio VN: tu 00:00 VN; dateTo la ngay cuoi cung (bao gom). */
function parseDateBound(raw: string, endExclusive: boolean): Date | null {
  const dayOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (dayOnly) {
    const base = new Date(`${dayOnly[1]}-${dayOnly[2]}-${dayOnly[3]}T00:00:00+07:00`);
    if (Number.isNaN(base.getTime())) return null;
    return endExclusive ? new Date(base.getTime() + 24 * 60 * 60 * 1000) : base;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const QUERY_KEYS = [
  "page",
  "pageSize",
  "cursor",
  "q",
  "status",
  "dateFrom",
  "dateTo",
  "channelId",
  "warehouseId",
  "customerId",
  "carrierProvider",
] as const;

export function parseOrdersQuery(params: URLSearchParams): OrdersQuery {
  const paginated = QUERY_KEYS.some((k) => params.has(k));
  const where: Record<string, unknown> = {};

  const q = (params.get("q") || "").trim().slice(0, 200);
  if (q) {
    const contains = { contains: q, mode: "insensitive" };
    where.OR = [
      { code: contains },
      { customerName: contains },
      { customerPhone: contains },
      { carrierTrackingCode: contains },
      { fullAddress: contains },
      { customerAddress: contains },
      { items: { some: { OR: [{ productName: contains }, { sku: contains }] } } },
    ];
  }

  let statusFilter: Record<string, unknown> | null = null;
  const statusRaw = (params.get("status") || "").trim();
  if (statusRaw) {
    const statuses = statusRaw
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    const invalid = statuses.filter(
      (s) => !(ORDER_STATUSES as readonly string[]).includes(s)
    );
    if (invalid.length > 0) {
      return {
        paginated,
        page: 1,
        pageSize: ORDERS_PAGE_SIZE_DEFAULT,
        cursor: null,
        where,
        whereWithoutStatus: where,
        error: `Trạng thái đơn không hợp lệ: ${invalid.join(", ")}`,
      };
    }
    statusFilter = statuses.length === 1 ? { status: statuses[0] } : { status: { in: statuses } };
  }

  const createdAt: Record<string, Date> = {};
  const dateFrom = params.get("dateFrom");
  if (dateFrom) {
    const bound = parseDateBound(dateFrom, false);
    if (!bound) {
      return {
        paginated, page: 1, pageSize: ORDERS_PAGE_SIZE_DEFAULT, cursor: null,
        where, whereWithoutStatus: where, error: "dateFrom không hợp lệ.",
      };
    }
    createdAt.gte = bound;
  }
  const dateTo = params.get("dateTo");
  if (dateTo) {
    const bound = parseDateBound(dateTo, true);
    if (!bound) {
      return {
        paginated, page: 1, pageSize: ORDERS_PAGE_SIZE_DEFAULT, cursor: null,
        where, whereWithoutStatus: where, error: "dateTo không hợp lệ.",
      };
    }
    // Ngay dang YYYY-MM-DD: bound la dau ngay hom sau (lt). ISO day du: lte.
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo.trim())) createdAt.lt = bound;
    else createdAt.lte = bound;
  }
  if (Object.keys(createdAt).length > 0) where.createdAt = createdAt;

  for (const key of ["channelId", "warehouseId", "customerId"] as const) {
    const value = (params.get(key) || "").trim();
    if (value) where[key] = value;
  }
  const carrier = (params.get("carrierProvider") || "").trim().toUpperCase();
  if (carrier) {
    if (!(CARRIER_PROVIDERS as readonly string[]).includes(carrier)) {
      return {
        paginated, page: 1, pageSize: ORDERS_PAGE_SIZE_DEFAULT, cursor: null,
        where, whereWithoutStatus: where, error: "carrierProvider không hợp lệ.",
      };
    }
    where.carrierProvider = carrier;
  }

  const whereWithoutStatus = { ...where };
  if (statusFilter) Object.assign(where, statusFilter);

  const pageRaw = Number(params.get("page"));
  const page = Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const pageSizeRaw = Number(params.get("pageSize"));
  const pageSize =
    Number.isInteger(pageSizeRaw) && pageSizeRaw > 0
      ? Math.min(pageSizeRaw, ORDERS_PAGE_SIZE_MAX)
      : ORDERS_PAGE_SIZE_DEFAULT;

  let cursor: OrdersQuery["cursor"] = null;
  const cursorRaw = params.get("cursor");
  if (cursorRaw) {
    cursor = decodeOrdersCursor(cursorRaw);
    if (!cursor) {
      return {
        paginated, page, pageSize, cursor: null,
        where, whereWithoutStatus, error: "cursor không hợp lệ.",
      };
    }
  }

  return { paginated, page, pageSize, cursor, where, whereWithoutStatus };
}

/** Dieu kien cursor (createdAt desc, id desc) ghep AND voi where loc. */
export function ordersCursorWhere(
  where: Record<string, unknown>,
  cursor: { createdAt: Date; id: string } | null
): Record<string, unknown> {
  if (!cursor) return where;
  return {
    AND: [
      where,
      {
        OR: [
          { createdAt: { lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, id: { lt: cursor.id } },
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Tra cuu don trung theo khach/SDT bang WHERE (khong doc toan bo don mo).
// ---------------------------------------------------------------------------

/** Cac dang SDT co the da luu trong DB cho 1 so da chuan hoa 0xxxxxxxxx. */
export function phoneStoredVariants(normalizedPhone: string): string[] {
  const digits = normalizedPhone.replace(/\D/g, "");
  if (digits.length !== 10 || !digits.startsWith("0")) return digits ? [digits] : [];
  const tail = digits.slice(1);
  return [digits, `+84${tail}`, `84${tail}`, `0084${tail}`];
}

/**
 * Dieu kien OR loc ung vien trung: dung customerId, hoac SDT luu dang
 * chuan/+84/84, hoac ket thuc bang 9 so cuoi (bat ca dang co dau cach
 * o dau so). Ung vien tra ve van phai doi chieu lai bang chuan hoa SDT
 * o tang tren de loai trung gia (endsWith co the khop so dai hon).
 */
export function duplicateOrderWhere(
  customerId: string | null | undefined,
  normalizedPhone: string | null | undefined
): Record<string, unknown> | null {
  const or: Record<string, unknown>[] = [];
  if (customerId) or.push({ customerId });
  const phone = (normalizedPhone || "").replace(/\D/g, "");
  if (phone.length >= 9) {
    or.push({ customerPhone: { in: phoneStoredVariants(phone) } });
    or.push({ customerPhone: { endsWith: phone.slice(-9) } });
  }
  if (or.length === 0) return null;
  return { OR: or };
}
