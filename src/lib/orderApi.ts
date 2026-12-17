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
 * han. totalPrice luon tinh lai = unitPrice * quantity - discount dong
 * (bo qua gia tri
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
      totalPrice: unitPrice * quantity - discount,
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
    ? input.items.reduce((sum, it) => sum + it.unitPrice * it.quantity - (it.discount || 0), 0)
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
  addressText?: string;
  fullText?: string;
}

function normalizeAddressTokens(value: string): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenContainsAddressPhrase(haystack: string, phrase: string): boolean {
  const h = normalizeAddressTokens(haystack);
  const n = normalizeAddressTokens(phrase);
  return !!n && ` ${h} `.includes(` ${n} `);
}

function sameAddressText(a?: string | null, b?: string | null): boolean {
  return normalizeAddressTokens(a || "") === normalizeAddressTokens(b || "");
}

function composeFullAddress(parts: {
  detail: string;
  ward: string;
  district: string;
  province: string;
}): string {
  const out: string[] = [];
  for (const part of [parts.detail, parts.ward, parts.district, parts.province]) {
    const v = (part || "").trim();
    if (!v) continue;
    if (out.length && tokenContainsAddressPhrase(out.join(", "), v)) continue;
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
  let rawText =
    typeof patch.fullAddress === "string" && patch.fullAddress.trim()
      ? patch.fullAddress.trim()
      : typeof patch.customerAddress === "string"
        ? patch.customerAddress.trim()
        : null;
  const detailPatch =
    typeof patch.detailAddress === "string" ? patch.detailAddress.trim() : undefined;
  const hasAdminPatch =
    patch.province !== undefined || patch.district !== undefined || patch.ward !== undefined;
  const detailIsRawCopy =
    detailPatch !== undefined && rawText !== null && detailPatch === rawText && !hasAdminPatch;

  const structuredHasValue = [patch.province, patch.district, patch.ward, patch.detailAddress].some(
    (v) => typeof v === "string" && v.trim() !== ""
  );
  if (
    (hasAdminPatch || detailPatch !== undefined) &&
    !detailIsRawCopy &&
    (structuredHasValue || !rawText)
  ) {
    let province =
      patch.province !== undefined ? textField(patch.province, 200) : (existing.province || "").trim();
    let district =
      patch.district !== undefined ? textField(patch.district, 200) : (existing.district || "").trim();
    let ward =
      patch.ward !== undefined ? textField(patch.ward, 200) : (existing.ward || "").trim();
    let detail =
      detailPatch !== undefined ? detailPatch : (existing.detailAddress || "").trim();

    const adminChanged =
      (patch.province !== undefined && !sameAddressText(province, existing.province)) ||
      (patch.district !== undefined && !sameAddressText(district, existing.district)) ||
      (patch.ward !== undefined && !sameAddressText(ward, existing.ward));
    const detailChanged =
      detailPatch !== undefined && !sameAddressText(detail, existing.detailAddress);
    const rawChanged =
      !!rawText &&
      !sameAddressText(rawText, existing.fullAddress) &&
      !sameAddressText(rawText, existing.customerAddress);

    // Detail field containing the whole entered address: extract house
    // detail from it and keep the whole text as the original.
    if (
      detail &&
      detail.length > 20 &&
      parseAddress &&
      ((province && tokenContainsAddressPhrase(detail, province)) ||
        (ward && tokenContainsAddressPhrase(detail, ward)) ||
        (district && tokenContainsAddressPhrase(detail, district)))
    ) {
      const parsedDetail = parseAddress(detail);
      if (parsedDetail && (parsedDetail.province || parsedDetail.ward || parsedDetail.district)) {
        if (!rawText) rawText = detail;
        detail = [parsedDetail.hamlet, parsedDetail.detail].filter(Boolean).join(", ");
      }
    }

    // A new complete entered address with unchanged split fields means
    // the split fields are stale (customer sent a new address). The
    // entered address wins; split fields are re-derived from it.
    if (rawText && rawChanged && !adminChanged && !detailChanged && parseAddress) {
      const parsed = parseAddress(rawText);
      if (parsed && parsed.province) {
        const full = parsed.addressText || parsed.fullText || rawText;
        return {
          shippingProvince: parsed.province.trim(),
          shippingDistrict: parsed.district.trim(),
          shippingWard: parsed.ward.trim(),
          shippingAddress: [parsed.hamlet, parsed.detail].filter(Boolean).join(", "),
          fullAddress: full,
          customerAddress: full,
        };
      }
      return {
        shippingProvince: "",
        shippingDistrict: "",
        shippingWard: "",
        shippingAddress: rawText,
        fullAddress: rawText,
        customerAddress: rawText,
      };
    }

    const composed = composeFullAddress({ detail, ward, district, province });
    // Preserve the entered original (landmarks/order) when it already
    // contains the current split fields. A manual admin/detail edit that
    // is not reflected in rawText wins via the composed address.
    const rawContainsCurrent =
      !!rawText &&
      (!detail || tokenContainsAddressPhrase(rawText, detail)) &&
      (!ward || tokenContainsAddressPhrase(rawText, ward)) &&
      (!district || tokenContainsAddressPhrase(rawText, district)) &&
      (!province || tokenContainsAddressPhrase(rawText, province));
    const full = rawContainsCurrent ? (rawText as string) : composed;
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
  const parsed = raw && parseAddress ? parseAddress(raw) : null;
  if (parsed && parsed.province) {
    const detail = [parsed.hamlet, parsed.detail]
      .map((p) => (p || "").trim())
      .filter(Boolean)
      .join(", ");
    const full = parsed.addressText || parsed.fullText || raw;
    return {
      shippingProvince: parsed.province.trim(),
      shippingDistrict: parsed.district.trim(),
      shippingWard: parsed.ward.trim(),
      shippingAddress: detail,
      fullAddress: full,
      customerAddress: full,
    };
  }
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
  /** Luon true: khong tham so cung phan trang mac dinh (khong tai toan bo). */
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

export function parseOrdersQuery(params: URLSearchParams): OrdersQuery {
  // Khong tham so: van phan trang mac dinh page=1/pageSize=50 thay vi
  // tai toan bo don. Tong hop dung GET /api/orders/summary.
  const paginated = true;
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

  const paymentMethod = (params.get("paymentMethod") || "").trim().toUpperCase();
  if (paymentMethod) {
    if (!(PAYMENT_METHODS as readonly string[]).includes(paymentMethod)) {
      return {
        paginated, page: 1, pageSize: ORDERS_PAGE_SIZE_DEFAULT, cursor: null,
        where, whereWithoutStatus: where, error: "paymentMethod không hợp lệ.",
      };
    }
    where.paymentMethod = paymentMethod;
  }
  const reconciledRaw = (params.get("reconciled") || "").trim().toLowerCase();
  if (reconciledRaw) {
    if (reconciledRaw !== "true" && reconciledRaw !== "false") {
      return {
        paginated, page: 1, pageSize: ORDERS_PAGE_SIZE_DEFAULT, cursor: null,
        where, whereWithoutStatus: where, error: "reconciled không hợp lệ.",
      };
    }
    where.reconciled = reconciledRaw === "true";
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

// ---------------------------------------------------------------------------
// May trang thai don (server la nguon su that; menu UI chi phan anh).
// - Cung trang thai = no-op hop le (idempotent, khong tru/hoan kho lai).
// - CANCELLED / RETURNED la trang thai cuoi: khong hoi sinh ve bat ky
//   trang thai nao (ke WAITING_SHIPPER khi day DVVC).
// - DELIVERED / PAID khong quay ve truoc giao, khong huy.
// - SHIPPED khong quay ve truoc giao, khong huy.
// - Huy chi khi chua giao cho DVVC (NEW..WAITING_SHIPPER).
// - Day DVVC chi tu trang thai truoc giao.
// ---------------------------------------------------------------------------
export const ORDER_TERMINAL_STATUSES: readonly OrderStatusValue[] = ["CANCELLED", "RETURNED"];
export const ORDER_PUSHABLE_STATUSES: readonly OrderStatusValue[] = [
  "NEW", "PENDING_STOCK", "CONFIRMED", "PACKING", "WAITING_SHIPPER",
];
export const ORDER_CANCELLABLE_STATUSES: readonly OrderStatusValue[] = [
  "NEW", "PENDING_STOCK", "CONFIRMED", "PACKING", "WAITING_SHIPPER",
];
export const ORDER_DELETABLE_STATUSES: readonly OrderStatusValue[] = [
  "NEW", "PENDING_STOCK", "CONFIRMED", "PACKING", "CANCELLED",
];

const PRE_SHIP: OrderStatusValue[] = ["NEW", "PENDING_STOCK", "CONFIRMED", "PACKING", "WAITING_SHIPPER"];
export const ORDER_STATUS_TRANSITIONS: Record<OrderStatusValue, readonly OrderStatusValue[]> = {
  NEW: [...PRE_SHIP, "CANCELLED"],
  PENDING_STOCK: [...PRE_SHIP, "CANCELLED"],
  CONFIRMED: [...PRE_SHIP, "CANCELLED"],
  PACKING: [...PRE_SHIP, "CANCELLED"],
  WAITING_SHIPPER: [...PRE_SHIP, "SHIPPED", "RETURNING", "RETURNED", "CANCELLED"],
  SHIPPED: ["SHIPPED", "DELIVERED", "PAID", "RETURNING", "EXCHANGING", "PARTIAL_RETURN", "RETURNED"],
  DELIVERED: ["DELIVERED", "PAID", "RETURNING", "EXCHANGING", "PARTIAL_RETURN", "RETURNED"],
  PAID: ["PAID", "DELIVERED", "RETURNING", "EXCHANGING", "PARTIAL_RETURN", "RETURNED"],
  RETURNING: ["RETURNING", "PARTIAL_RETURN", "RETURNED", "EXCHANGING"],
  EXCHANGING: ["EXCHANGING", "SHIPPED", "DELIVERED", "PARTIAL_RETURN", "RETURNED"],
  PARTIAL_RETURN: ["PARTIAL_RETURN", "RETURNING", "RETURNED", "DELIVERED", "PAID"],
  RETURNED: ["RETURNED"],
  CANCELLED: ["CANCELLED"],
};

export function canTransitionOrderStatus(from: string, to: string): boolean {
  const allowed = ORDER_STATUS_TRANSITIONS[from as OrderStatusValue];
  return !!allowed && (allowed as readonly string[]).includes(to);
}

export function orderStatusTransitionError(from: string, to: string): string | null {
  if (from === to) return null;
  if (canTransitionOrderStatus(from, to)) return null;
  if ((ORDER_TERMINAL_STATUSES as readonly string[]).includes(from)) {
    return `Đơn đã ${from === "CANCELLED" ? "hủy" : "hoàn"} nên không đổi trạng thái được nữa.`;
  }
  if (to === "CANCELLED") {
    return "Đơn đã giao cho đơn vị vận chuyển / đã giao nên không hủy được.";
  }
  return `Không đổi trạng thái đơn từ ${from} sang ${to} được.`;
}

/** Bang chung SPX da xac nhan huy van don: ma so 8 (duong API/huy trong
 *  app) hoac chu trang thai portal "Cancelled" da dong bo ve (duong
 *  cookie khong tra ma so, vd huy tren spx.vn roi dong bo). */
export function isSpxWaybillCancelled(order: {
  spxStatus?: number | null;
  spxStatusText?: string | null;
}): boolean {
  if (order.spxStatus === 8) return true;
  const text = String(order.spxStatusText || "").trim().toLowerCase();
  return (
    /^cancelled\b/.test(text) ||
    /^canceled\b/.test(text) ||
    text.includes("— cancelled") ||
    text.includes("- cancelled") ||
    text.includes("đã hủy")
  );
}

/** Don co van don SPX dang song (chua xac nhan huy) thi khong huy/xoa local. */
export function hasActiveSpxWaybill(order: {
  carrierProvider?: string | null;
  carrierTrackingCode?: string | null;
  spxStatus?: number | null;
  spxStatusText?: string | null;
}): boolean {
  return (
    order.carrierProvider === "SPX" &&
    !!(order.carrierTrackingCode || "").trim() &&
    !isSpxWaybillCancelled(order)
  );
}

/** Xoa duoc: trang thai xoa duoc va khong con van don SPX song; rieng don
 *  WAITING_SHIPPER ma van don SPX da xac nhan huy thi xoa duoc luon
 *  (hoan kho trong DELETE nhu don chua huy). */
export function isOrderDeletable(order: {
  status: string;
  carrierProvider?: string | null;
  carrierTrackingCode?: string | null;
  spxStatus?: number | null;
  spxStatusText?: string | null;
}): boolean {
  if (hasActiveSpxWaybill(order)) return false;
  if ((ORDER_DELETABLE_STATUSES as readonly string[]).includes(order.status)) return true;
  return order.status === "WAITING_SHIPPER" && isSpxWaybillCancelled(order);
}

// ---------------------------------------------------------------------------
// Ton kho: chi dung dong (warehouseId, productId, variantId) khop tuyet
// doi — khong lay dong kho/bien the khac. Thieu dong hoac thieu ton (va
// san pham khong cho am) la loi ro rang de route rollback, khong clamp
// am tham ve 0 nhu truoc.
// ---------------------------------------------------------------------------
export interface InventoryGroup {
  productId: string;
  variantId: string | null;
  quantity: number;
  productName?: string;
}
export interface InventoryRowRef {
  id: string;
  warehouseId: string;
  productId: string;
  variantId: string | null;
  availableStock: number;
}
export type InventoryPlan =
  | { ok: true; ops: { rowId: string; productId: string; quantity: number; allowNegative: boolean }[] }
  | { ok: false; error: string };

export function groupInventoryItems(
  items: { productId?: string; variantId?: string | null; quantity?: number; productName?: string }[]
): InventoryGroup[] {
  const groups = new Map<string, InventoryGroup>();
  for (const item of items || []) {
    if (!item?.productId) continue;
    const variantId = item.variantId || null;
    const key = `${item.productId}__${variantId ?? ""}`;
    const qty = Math.max(1, Math.trunc(Number(item.quantity) || 1));
    const g = groups.get(key);
    if (g) g.quantity += qty;
    else groups.set(key, { productId: item.productId, variantId, quantity: qty, productName: item.productName });
  }
  return [...groups.values()];
}

export function planInventoryDeduction(
  groups: InventoryGroup[],
  rows: InventoryRowRef[],
  warehouseId: string,
  allowNegativeByProduct: Map<string, boolean>
): InventoryPlan {
  const ops: { rowId: string; productId: string; quantity: number; allowNegative: boolean }[] = [];
  for (const g of groups) {
    const row = rows.find(
      (r) => r.warehouseId === warehouseId && r.productId === g.productId && (r.variantId ?? null) === g.variantId
    );
    const label = g.productName || g.productId;
    if (!row) {
      return { ok: false, error: `Sản phẩm "${label}" chưa có tồn kho ở kho của đơn, không trừ kho được.` };
    }
    const allowNegative = !!allowNegativeByProduct.get(g.productId);
    if (!allowNegative && (row.availableStock ?? 0) < g.quantity) {
      return {
        ok: false,
        error: `Sản phẩm "${label}" không đủ tồn kho ở kho của đơn (còn ${row.availableStock ?? 0}, cần ${g.quantity}).`,
      };
    }
    ops.push({ rowId: row.id, productId: g.productId, quantity: g.quantity, allowNegative });
  }
  return { ok: true, ops };
}

// ---------------------------------------------------------------------------
// Khoa tao van don SPX theo don (idempotency) dung cot carrierStatus san
// co, khong can migration:
//   SPX_CREATE_CLAIMED:<token>:<epochMs>   dang goi SPX
//   SPX_CREATE_UNCERTAIN:<token>:<epochMs> ket qua chua ro (loi mang /
//     SPX khong tra ma / ghi DB sau khi tao loi) — phai doi chieu danh
//     sach don SPX truoc khi tao lai.
// Claim cu hon SPX_CREATE_CLAIM_STALE_MS coi nhu tien trinh chet giua
// chung: cung phai doi chieu danh sach truoc khi tao lai.
// ---------------------------------------------------------------------------
export const SPX_CREATE_CLAIM_STALE_MS = 10 * 60 * 1000;
export type SpxCreateClaimState = "claimed" | "uncertain";
export interface SpxCreateClaim { state: SpxCreateClaimState; token: string; at: number }

export function formatSpxCreateClaim(state: SpxCreateClaimState, token: string, at: number): string {
  return `SPX_CREATE_${state === "claimed" ? "CLAIMED" : "UNCERTAIN"}:${token}:${at}`;
}
export function parseSpxCreateClaim(carrierStatus: string | null | undefined): SpxCreateClaim | null {
  const m = /^SPX_CREATE_(CLAIMED|UNCERTAIN):([^:]+):(\d+)$/.exec((carrierStatus || "").trim());
  if (!m) return null;
  return { state: m[1] === "CLAIMED" ? "claimed" : "uncertain", token: m[2], at: Number(m[3]) };
}

export type SpxCreateDecision =
  | { action: "create" }
  | { action: "reconcile"; claim: SpxCreateClaim }
  | { action: "in-progress"; claim: SpxCreateClaim }
  | { action: "blocked"; error: string };

export function decideSpxCreate(order: {
  status: string;
  carrierTrackingCode?: string | null;
  carrierStatus?: string | null;
}, now: number): SpxCreateDecision {
  if ((order.carrierTrackingCode || "").trim()) {
    return { action: "blocked", error: `Đơn đã có mã vận đơn ${order.carrierTrackingCode}, không tạo lại.` };
  }
  if (!(ORDER_PUSHABLE_STATUSES as readonly string[]).includes(order.status)) {
    return { action: "blocked", error: "Đơn ở trạng thái này không tạo vận đơn SPX được (đơn đã hủy/hoàn/đã giao hoặc đang vận chuyển)." };
  }
  const claim = parseSpxCreateClaim(order.carrierStatus);
  if (!claim) return { action: "create" };
  if (claim.state === "claimed" && now - claim.at < SPX_CREATE_CLAIM_STALE_MS) {
    return { action: "in-progress", claim };
  }
  return { action: "reconcile", claim };
}

/** trackingNo client gui phai khop ma van don cua dung don; lech = chan. */
export function spxTrackingMismatchError(
  orderTrackingCode: string | null | undefined,
  bodyTrackingNo: unknown
): string | null {
  if (bodyTrackingNo === undefined || bodyTrackingNo === null || bodyTrackingNo === "") return null;
  if (typeof bodyTrackingNo !== "string") return "Mã vận đơn không hợp lệ.";
  const stored = (orderTrackingCode || "").trim();
  if (!stored) return "Đơn chưa có mã vận đơn SPX, không thao tác theo mã gửi lên được.";
  if (bodyTrackingNo.trim() !== stored) {
    return "Mã vận đơn gửi lên không khớp mã vận đơn của đơn này, đã chặn để tránh thao tác nhầm đơn khác.";
  }
  return null;
}

function digitsOnly(v: unknown): string {
  return typeof v === "string" || typeof v === "number" ? String(v).replace(/\D/g, "") : "";
}
function phoneTail(v: unknown): string {
  const d = digitsOnly(v);
  return d.length >= 9 ? d.slice(-9) : "";
}

/**
 * Doi chieu danh sach don SPX (list_all_order) sau mot lan tao chua ro.
 * Uu tien khop ma don (customer_tracking_no / order_id / ...) neu SPX co
 * luu; khong co thi khop SDT nguoi nhan + COD + moc tao gan claim. Chi
 * nhan khi duy nhat 1 ung vien va ma do chua gan cho don local nao khac
 * (route kiem tra them) — mo ho thi tra null de khong gan nham.
 */
export type SpxListMatchResult =
  | { status: "match"; trackingNo: string; orderSn?: string }
  | { status: "none" }
  | { status: "ambiguous"; candidateCount: number };

export function findSpxListMatchResult(
  list: unknown[],
  target: { orderCode: string; phone: string; codAmount: number; claimAt: number }
): SpxListMatchResult {
  const entries = (Array.isArray(list) ? list : []).map((it: any) => {
    const oi = it?.order_info || it || {};
    const di = it?.deliver_info || oi.deliver_info || {};
    const fi = it?.fulfillment_info || oi.fulfillment_info || {};
    const pi = it?.parcel_info || oi.parcel_info || {};
    return {
      trackingNo: String(oi.spx_tn || oi.tracking_no || it?.spx_tn || it?.tracking_no || ""),
      orderSn: oi.order_sn || it?.order_sn || undefined,
      codes: [pi.customer_tracking_no, oi.customer_tracking_no, oi.order_id, oi.client_order_id, oi.partner_order_id, it?.order_id]
        .map((v: unknown) => (typeof v === "string" ? v.trim() : ""))
        .filter(Boolean),
      phone: di.deliver_phone || oi.deliver_phone || oi.receiver_phone || "",
      cod: Number(fi.cod_amount ?? oi.cod_amount ?? NaN),
      createdAtMs: Number(oi.ctime || oi.create_time || it?.ctime || 0) * (Number(oi.ctime || oi.create_time || it?.ctime || 0) > 1e12 ? 1 : 1000),
      cancelled: !!(it?.tracking_info?.canceled_time || oi.canceled_time),
    };
  }).filter((e) => e.trackingNo && !e.cancelled);

  const byCode = entries.filter(
    (e) =>
      target.orderCode &&
      e.codes.some((c) => c === target.orderCode || c.startsWith(`${target.orderCode}-`))
  );
  const pool = byCode.length > 0 ? byCode : entries.filter((e) => {
    if (!phoneTail(target.phone) || phoneTail(e.phone) !== phoneTail(target.phone)) return false;
    if (Number.isFinite(e.cod) && Math.round(e.cod) !== Math.round(target.codAmount)) return false;
    // Chi nhan don SPX tao quanh moc claim (truoc 5 phut den sau 2 gio);
    // thieu moc tao thi khong du can cu khop theo SDT/COD.
    if (!e.createdAtMs) return false;
    return e.createdAtMs >= target.claimAt - 5 * 60 * 1000 && e.createdAtMs <= target.claimAt + 2 * 60 * 60 * 1000;
  });
  if (pool.length === 0) return { status: "none" };
  if (pool.length > 1) return { status: "ambiguous", candidateCount: pool.length };
  return { status: "match", trackingNo: pool[0].trackingNo, orderSn: pool[0].orderSn };
}

export function findSpxListMatch(
  list: unknown[],
  target: { orderCode: string; phone: string; codAmount: number; claimAt: number }
): { trackingNo: string; orderSn?: string } | null {
  const result = findSpxListMatchResult(list, target);
  return result.status === "match"
    ? { trackingNo: result.trackingNo, orderSn: result.orderSn }
    : null;
}
