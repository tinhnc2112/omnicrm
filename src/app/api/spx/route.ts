import { NextRequest, NextResponse } from "next/server";

// A push chains ~10 SPX portal calls; give the function the same
// ceiling as the sync routes instead of the platform default.
export const maxDuration = 300;
import { getProductsForOrderItems, ORDER_SELECT } from "@/lib/dataStorage";
import { getPrisma } from "@/lib/prisma";
import { toOrder } from "@/lib/mappers";
import { getSpxConfig, saveSpxConfig, publicSpxConfig } from "@/lib/spxConfig";
import {
  spxCreateOrder,
  spxCancelOrder,
  spxTrackOrders,
  spxCheckFee,
  spxGetOrderFee,
  spxGetWaybill,
  spxUpdateOrderV2,
  nextPickupTimestamp,
  SPX_ORDER_STATUS_TEXT,
  SpxApiError,
  isSpxApiUncertainOutcome,
} from "@/lib/spxClient";
import {
  validateOrderForCarrier,
  resolveCarrierAddress,
  resolveCarrierPhone,
} from "@/lib/orderShippingValidation";
import {
  getSpxCookieConfig,
  spxCookieCreateOrder,
  spxCookieCheckFee,
  spxCookieTrackOrder,
  spxCookieCancelOrder,
  spxCookieUpdatePartialDelivery,
  spxCookieCheckSession,
  spxCookieListRecentOrders,
  isUnsupportedCodDeliverAddressError,
  isSpxUncertainOutcome,
  SpxCookieSessionExpiredError,
  SpxCookieNotConfiguredError,
  SpxCookieNotFoundError,
} from "@/lib/spxCookieClient";
import { resolveSpxOrderStatus, spxIndicatesCancelled, spxIndicatesPartialReturn } from "@/lib/spxOrderStatus";
import { isReturnStatus, recordCustomerReturnHistory, removeFalsePartialReturnHistory } from "@/lib/customerReturnHistory";
import {
  ORDER_PUSHABLE_STATUSES,
  decideSpxCreate,
  findSpxListMatchResult,
  formatSpxCreateClaim,
  parseSpxCreateClaim,
  spxTrackingMismatchError,
} from "@/lib/orderApi";
import { syncSpxConversationEvents } from "@/lib/spxConversationEvents";
import {
  extractSpxMutualCheckFee,
  mergeSpxMutualCheckMarker,
  parseSpxMutualCheckChoice,
  parseSpxMutualCheckMarker,
  resolveSpxMutualCheck,
} from "@/lib/spxMutualCheck";
import {
  SPX_PARTIAL_DELIVERY_UNSUPPORTED_NOTE,
  extractSpxPartialDeliveryFee,
  isSpxPartialDeliveryEligible,
  isSpxPartialDeliveryUnsupportedError,
  mergeSpxPartialDeliveryMarker,
  parseSpxPartialDeliveryChoice,
  parseSpxPartialDeliveryMarker,
  resolveSpxPartialDelivery,
  resolveSpxPartialDeliveryForOrder,
  type SpxPartialDeliveryResolution,
} from "@/lib/spxPartialDelivery";
import {
  appendSpxPushAttempt,
  buildSpxPushAttempt,
  parseSpxPushAttempts,
  spxPushAttemptKey,
} from "@/lib/spxPushAttemptLog";
import {
  classifySpxPushError,
  spxPushErrorBody,
  validateSpxCodAmount,
} from "@/lib/spxPushErrors";

// Các thao tác SPX trên đơn FB CRM. Mọi key đều nằm phía server, route này
// không bao giờ trả key về client.

function parcelCategoryByWeight(weightKg: number): number {
  if (weightKg < 2) return 1;
  if (weightKg < 10) return 2;
  return 3;
}

function resolveDeliverAddress(order: any) {
  // Dung chung cach tach dia chi voi gate day don (orderShippingValidation)
  // de phi uoc tinh va van don that khong lech nhau.
  const d = resolveCarrierAddress(order);
  if (!d) {
    const missing = [
      !order.province && !order.customerAddress && !order.fullAddress ? "tỉnh/thành" : "",
      !order.ward && !order.customerAddress && !order.fullAddress ? "xã/phường" : "",
      !order.address && !order.customerAddress && !order.fullAddress ? "số nhà/đường" : "",
    ].filter(Boolean);
    throw new Error(
      `Địa chỉ nhận hàng chưa đủ để lấy mã tuyến SPX${missing.length ? ` (thiếu ${missing.join(", ")})` : ""}. Địa chỉ gốc vẫn giữ nguyên; bổ sung tỉnh + xã/phường (địa chỉ mới 2 cấp) hoặc xã + quận/huyện + tỉnh (địa chỉ cũ) rồi đẩy lại.`
    );
  }
  return d;
}

/**
 * Can 1 mon hang (g) — uu tien theo thu tu:
 * 1) weightGrams da luu tren item (snapshot luc tao don),
 * 2) BIEN THE da chon (variantId/sku) — vi du Toi T1 100g, T2 200g,
 * 3) can san pham goc (fallback cho mon khong co bien the).
 * LUU Y: khong duoc lay can san pham truoc bien the — san pham nao cung
 * co weightGrams = 100 nen lay truoc se lam bien the 200g bi tinh nham 100g.
 */
function resolveItemWeightGrams(products: any[], it: any): number {
  if (typeof it.weightGrams === "number" && it.weightGrams > 0) return it.weightGrams;
  const prod: any = (products || []).find(
    (p: any) => p.id === it.productId || p.sku === it.sku
  );
  if (prod) {
    if (Array.isArray(prod.variants)) {
      const v = prod.variants.find((x: any) => x.id === it.variantId || x.sku === it.sku);
      if (v && Number(v.weightGrams) > 0) return Number(v.weightGrams);
    }
    if (Number(prod.weightGrams) > 0) return Number(prod.weightGrams);
  }
  return 0;
}

async function resolveWeightGrams(order: any, products: any[]): Promise<number> {
  const items = await resolveOrderItemsWithWeight(order, products);
  return items.reduce((sum: number, it: any) => sum + it.weightGrams * it.quantity, 0);
}

/**
 * Canonical SPX items: group only the same variant/SKU/name/weight/
 * effective price. 100g/200g variants stay distinct; the same variant
 * at two prices or different SKUs with the same display name get a
 * deterministic suffix instead of SPX duplicate-name 20712 or losing a
 * SKU. Quantity/weight/price are validated, never silently coerced.
 */
async function resolveOrderItemsWithWeight(order: any, products: any[]) {
  if (!order.items?.length) {
    throw new Error("Đơn chưa có sản phẩm nên chưa đẩy được SPX. Thêm sản phẩm rồi đẩy lại.");
  }
  const grouped = new Map<string, any>();
  for (const it of order.items || []) {
    const quantity = Number(it.quantity);
    const baseName = String(it.productName || it.sku || "Hàng hóa").trim();
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new Error(`Sản phẩm "${baseName}" có số lượng không hợp lệ (${it.quantity}). Số lượng phải là số nguyên dương.`);
    }
    const weightGrams = resolveItemWeightGrams(products, it);
    if (!Number.isFinite(weightGrams) || weightGrams <= 0) {
      throw new Error(`Sản phẩm "${baseName}" chưa có cân nặng nên chưa đẩy được SPX. Bổ sung cân nặng biến thể rồi đẩy lại.`);
    }
    const unitPrice = Number(it.unitPrice || 0);
    const totalPrice = Number(it.totalPrice || 0);
    const price =
      totalPrice > 0 && (unitPrice <= 0 || Math.round(unitPrice * quantity) !== Math.round(totalPrice))
        ? Math.round(totalPrice / quantity)
        : unitPrice;
    if (!Number.isFinite(price) || price < 0) {
      throw new Error(`Sản phẩm "${baseName}" có giá không hợp lệ. Kiểm tra lại giá bán/giảm giá rồi đẩy lại.`);
    }
    const name =
      !new RegExp(`(^|\\D)${weightGrams}\\s*g\\b`, "i").test(baseName)
        ? `${baseName} ${weightGrams}g`
        : baseName;
    const sku = String(it.sku || "");
    const variantId = String(it.variantId || "");
    const productId = String(it.productId || "");
    const key = [variantId, sku, productId, name, weightGrams, price].join("|");
    const existing = grouped.get(key);
    if (existing) existing.quantity += quantity;
    else grouped.set(key, { name, sku, variantId, productId, weightGrams, price, quantity });
  }
  const items = [...grouped.values()];
  const nameCounts = new Map<string, number>();
  for (const item of items) nameCounts.set(item.name, (nameCounts.get(item.name) || 0) + 1);
  const seen = new Map<string, number>();
  for (const item of items) {
    if ((nameCounts.get(item.name) || 0) <= 1) continue;
    const discriminator = item.sku || (item.variantId ? item.variantId.slice(-4) : "");
    let candidate = discriminator ? `${item.name} (${discriminator})` : item.name;
    const count = (seen.get(candidate) || 0) + 1;
    seen.set(candidate, count);
    if (count > 1 || !discriminator) candidate = `${candidate} #${count + (discriminator ? 0 : 1)}`;
    item.name = candidate;
  }
  return items;
}

function codForOrder(order: any): { codAmount: number; isCod: boolean } {
  const codAmount = Number(order.codAmount || 0);
  const error = validateSpxCodAmount(codAmount, order.totalAmount);
  if (error) throw new Error(error);
  // Remaining collectable amount wins over the payment-method label:
  // partial transfer with codAmount > 0 must still collect COD.
  return { codAmount, isCod: codAmount > 0 };
}

async function senderOrThrow() {
  const config = await getSpxConfig();
  const sender = config?.sender;
  if (!sender || !sender.name || !sender.phone || !sender.state || !sender.city || !sender.detailAddress) {
    throw new Error("Chưa nhập đủ địa chỉ kho/lấy hàng SPX: cần tên, số điện thoại, tỉnh, xã/phường hoặc quận/huyện + xã/phường, và số nhà/đường trong cấu hình người gửi SPX.");
  }
  return sender;
}

// Chi lay 1 don theo id (kem items + customer/channel/warehouse nhu
// getOrders) roi map qua toOrder — giong het 1 phan tu cua getOrders()
// nhung khong tai toan bo bang don. Dung cho moi action SPX can don.
async function getSingleOrder(orderId: string) {
  const prisma = getPrisma();
  const row = await prisma.order.findUnique({
    where: { id: orderId },
    select: { ...ORDER_SELECT, carrierStatus: true },
  });
  if (!row) return null;
  const order: any = toOrder(row);
  // carrierStatus chua claim tao van don (orderApi) — ORDER_SELECT/
  // mapper khong mang truong nay nen gan rieng cho route dung.
  order.carrierStatus = (row as any).carrierStatus ?? null;
  return order;
}

// ---------- Khoa / idempotency tao van don theo don ----------
// Claim ghi vao carrierStatus bang updateMany co dieu kien (CAS) TRUOC
// khi goi SPX: 2 request dong thoi chi 1 thang. Ket qua chua ro thi ghi
// UNCERTAIN va lan sau phai doi chieu danh sach SPX truoc khi tao lai.
function spxConflict(error: string) {
  const classified = classifySpxPushError(new Error(error));
  return NextResponse.json(
    {
      success: false,
      error,
      category: classified.category,
      code: classified.code,
      retryable: classified.retryable,
      userAction: classified.userAction,
      uncertain: classified.uncertain,
    },
    { status: 409 }
  );
}

/**
 * Đồng kiểm SPX cho 1 request: validate lựa chọn client (chỉ boolean,
 * thử hàng bị từ chối), rồi resolve theo thứ tự lựa chọn gửi lên ->
 * lựa chọn đã ghi trên đơn -> mặc định của từng action (tạo/tính phí:
 * BẬT; sửa vận đơn đã tạo: giữ như lúc tạo, đơn cũ chưa ghi thì TẮT).
 */
function mutualCheckForRequest(
  body: any,
  order: any | null,
  fallback: boolean
): { value: boolean } | NextResponse {
  const parsed = parseSpxMutualCheckChoice(body);
  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
  }
  const recorded = parseSpxMutualCheckMarker(order?.carrierNote)?.allowMutualCheck;
  return { value: resolveSpxMutualCheck(parsed.value, recorded, fallback) };
}

/**
 * Giao một phần theo ngữ cảnh:
 * - Tính phí/tạo vận đơn mới: mặc định BẬT (anh chốt 26/12/2026),
 *   anh tắt rõ ràng hoặc lựa chọn đã ghi trên đơn được giữ; đơn chỉ
 *   1 sản phẩm tự tắt kèm ghi chú, không chặn đẩy.
 * - Vận đơn đã tạo (đồng bộ COD/cập nhật dịch vụ): không tự đổi;
 *   lựa chọn gửi lên -> đã ghi trên đơn -> tắt.
 */
function partialDeliveryForRequest(
  body: any,
  order: any | null,
  mode: "create" | "existing"
): SpxPartialDeliveryResolution | NextResponse {
  const parsed = parseSpxPartialDeliveryChoice(body);
  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
  }
  const recorded = parseSpxPartialDeliveryMarker(order?.carrierNote)?.allowPartialDelivery;
  if (mode === "create") {
    return resolveSpxPartialDeliveryForOrder(parsed.value, recorded, order?.items, true);
  }
  const requested = resolveSpxPartialDelivery(parsed.value, recorded, false);
  return {
    requested,
    value: requested,
    eligible: isSpxPartialDeliveryEligible(order?.items),
  };
}

function partialDeliveryResponseFields(
  allowPartialDelivery: boolean,
  feeSource: any,
  note?: string
) {
  const partialDeliveryFee =
    typeof feeSource?.partialDeliveryFee === "number"
      ? feeSource.partialDeliveryFee
      : extractSpxPartialDeliveryFee(feeSource);
  return {
    allowPartialDelivery,
    allow_partial_delivery: allowPartialDelivery ? 1 : 0,
    ...(note ? { partialDeliveryNote: note } : {}),
    ...(partialDeliveryFee !== undefined
      ? { partialDeliveryFee, partial_delivery_service_fee: partialDeliveryFee }
      : {}),
  };
}

/**
 * SPX từ chối chắc chắn riêng dịch vụ giao một phần thì thử lại đúng
 * một lần với dịch vụ tắt, để mặc định bật không làm hỏng lượt đẩy.
 * Lỗi chưa rõ kết quả không thử lại vì vận đơn có thể đã được tạo.
 */
async function runWithPartialDeliveryFallback<T>(
  partialDelivery: SpxPartialDeliveryResolution,
  run: (allowPartialDelivery: boolean) => Promise<T>,
  onFallback: (next: SpxPartialDeliveryResolution) => void
): Promise<T> {
  try {
    return await run(partialDelivery.value);
  } catch (e) {
    if (
      !partialDelivery.value ||
      isSpxUncertainOutcome(e) ||
      isSpxApiUncertainOutcome(e) ||
      !isSpxPartialDeliveryUnsupportedError(e)
    ) {
      throw e;
    }
    const fallback: SpxPartialDeliveryResolution = {
      ...partialDelivery,
      value: false,
      note: SPX_PARTIAL_DELIVERY_UNSUPPORTED_NOTE,
    };
    onFallback(fallback);
    return run(false);
  }
}

function mutualCheckResponseFields(allowMutualCheck: boolean, feeSource: any) {
  const mutualCheckFee = extractSpxMutualCheckFee(feeSource);
  return {
    allowMutualCheck,
    allow_mutual_check: allowMutualCheck ? 1 : 0,
    allow_try_on: 0,
    ...(mutualCheckFee !== undefined
      ? { mutualCheckFee, mutual_check_service_fee: mutualCheckFee }
      : {}),
  };
}

async function claimSpxCreate(order: any): Promise<{ token: string; claimValue: string } | NextResponse> {
  const decision = decideSpxCreate(order, Date.now());
  if (decision.action === "blocked") return spxConflict(decision.error);
  if (decision.action === "in-progress") {
    return spxConflict("Đơn đang được tạo vận đơn SPX ở một yêu cầu khác, vui lòng chờ rồi tải lại.");
  }
  // decision "reconcile" da duoc xu ly truoc khi vao day (doi chieu danh
  // sach xong, khong thay van don) — claim CAS tu gia tri claim cu.
  const token = Math.random().toString(36).slice(2, 10);
  const claimValue = formatSpxCreateClaim("claimed", token, Date.now());
  const claimed = await getPrisma().order.updateMany({
    where: {
      id: order.id,
      carrierTrackingCode: null,
      status: { in: [...ORDER_PUSHABLE_STATUSES] },
      carrierStatus: order.carrierStatus ?? null,
    },
    data: { carrierStatus: claimValue, carrierProvider: "SPX" },
  });
  if (claimed.count !== 1) {
    return spxConflict("Đơn vừa thay đổi hoặc đang được tạo vận đơn ở nơi khác, vui lòng tải lại rồi thử lại.");
  }
  order.carrierStatus = claimValue;
  return { token, claimValue };
}

async function finalizeSpxCreate(order: any, claimValue: string, data: Record<string, unknown>) {
  const updated = await getPrisma().order.updateMany({
    where: {
      id: order.id,
      carrierStatus: claimValue,
      carrierTrackingCode: null,
      status: { in: [...ORDER_PUSHABLE_STATUSES] },
    },
    // Van don SPX da tao that thi don phai sang Cho chuyen hang ngay
    // trong cung lenh ghi nay, khong phu thuoc giao dien PATCH them
    // (don 0159 day qua API xong van NEW cho toi khi PATCH rieng).
    data: {
      ...data,
      status: (data as any).status || "WAITING_SHIPPER",
      carrierStatus: null,
      syncedToCarrierAt: new Date(),
    } as any,
  });
  return updated.count === 1;
}

async function failSpxCreate(order: any, claimValue: string, definite: boolean) {
  const parsed = parseSpxCreateClaim(claimValue);
  const token = parsed?.token || "unknown";
  await getPrisma().order.updateMany({
    where: { id: order.id, carrierStatus: claimValue, carrierTrackingCode: null },
    data: {
      carrierStatus: definite
        ? null
        : formatSpxCreateClaim("uncertain", token, parsed?.at || Date.now()),
    },
  }).catch((e: unknown) => console.error("[spx create] ghi trang thai claim loi:", e));
}

/** Durable attempt log: exact step/error survives Vercel log expiry. */
async function recordSpxPushAttempt(
  orderId: string,
  attempt: ReturnType<typeof buildSpxPushAttempt>
) {
  try {
    const prisma = getPrisma();
    const key = spxPushAttemptKey(orderId);
    const row = await prisma.appConfig.findUnique({ where: { key } });
    const next = appendSpxPushAttempt(parseSpxPushAttempts(row?.value), attempt);
    await prisma.appConfig.upsert({
      where: { key },
      create: { key, value: JSON.stringify(next) },
      update: { value: JSON.stringify(next) },
    });
  } catch (e) {
    console.error("[spx create] ghi nhat ky lan day loi:", e);
  }
}

/** Doi chieu danh sach SPX khi claim cu/uncertain. Tra ve response neu
 *  da nhan van don tim thay / mo ho; null neu danh sach khong co van don
 *  cua don nay (duoc tao lai). */
async function fetchSpxOrdersForReconcile(claimAt: number): Promise<unknown[]> {
  const all: unknown[] = [];
  for (let page = 0; page < 5; page++) {
    const list = await spxCookieListRecentOrders(100, page * 100);
    all.push(...list);
    if (list.length < 100) break;
    const oldest = Math.min(
      ...list.map((it: any) => {
        const raw = Number(it?.order_info?.ctime || it?.ctime || 0);
        return raw > 1e12 ? raw : raw * 1000;
      }).filter((n: number) => n > 0)
    );
    if (Number.isFinite(oldest) && oldest < claimAt - 5 * 60 * 1000) break;
  }
  return all;
}

async function reconcileSpxCreate(
  order: any,
  list: unknown[]
): Promise<NextResponse | null> {
  const claim = parseSpxCreateClaim(order.carrierStatus);
  if (!claim) return null;
  const result = findSpxListMatchResult(list, {
    orderCode: order.orderCode || order.code || order.id,
    phone: resolveCarrierPhone(order),
    codAmount: Number(order.codAmount || 0),
    claimAt: claim.at,
  });
  if (result.status === "none") return null;
  if (result.status === "ambiguous") {
    return NextResponse.json(
      {
        success: false,
        category: "UNCERTAIN",
        code: "SPX_RECONCILE_AMBIGUOUS",
        retryable: false,
        uncertain: true,
        error: `Có ${result.candidateCount} vận đơn SPX cùng khớp số điện thoại/COD quanh lần tạo trước nên chưa rõ vận đơn nào của đơn này. App không tạo lại để tránh trùng COD.`,
        userAction: "Đối chiếu mã đơn/số điện thoại/COD trên SPX và gắn đúng mã vận đơn vào đơn trước khi đẩy lại.",
      },
      { status: 409 }
    );
  }
  const match = result;
  const attached = await getPrisma().order.findFirst({
    where: { carrierTrackingCode: match.trackingNo, id: { not: order.id } },
    select: { id: true, code: true },
  });
  if (attached) {
    return spxConflict(
      `Vận đơn SPX khớp với đơn này đang gắn cho đơn ${attached.code} khác, cần kiểm tra tay trên SPX trước khi tạo lại.`
    );
  }
  const adopted = await getPrisma().order.updateMany({
    where: {
      id: order.id,
      carrierStatus: order.carrierStatus,
      carrierTrackingCode: null,
      status: { in: [...ORDER_PUSHABLE_STATUSES] },
    },
    data: {
      status: "WAITING_SHIPPER",
      carrierProvider: "SPX",
      carrierTrackingCode: match.trackingNo,
      carrierStatus: null,
      spxStatus: 3,
      spxStatusText: SPX_ORDER_STATUS_TEXT[3],
      syncedToCarrierAt: new Date(),
    },
  });
  if (adopted.count !== 1) {
    return spxConflict("Đơn vừa thay đổi khi đối chiếu vận đơn SPX, vui lòng tải lại.");
  }
  return NextResponse.json({
    success: true,
    reconciled: true,
    data: { trackingNo: match.trackingNo, tracking_no: match.trackingNo, order_sn: match.orderSn },
  });
}

/** Ghi trang thai cho huy ro rang khi SPX chua xac nhan huy: don local
 *  giu nguyen trang thai, carrierStatus danh dau SPX_CANCEL_PENDING. */
async function markSpxCancelPending(order: any) {
  await getPrisma().order.updateMany({
    where: { id: order.id, carrierTrackingCode: order.carrierTrackingCode },
    data: { carrierStatus: `SPX_CANCEL_PENDING:${Date.now()}` },
  }).catch((e: unknown) => console.error("[spx cancel] ghi cho huy loi:", e));
}
async function markSpxCancelled(order: any) {
  await getPrisma().order.updateMany({
    where: { id: order.id, carrierTrackingCode: order.carrierTrackingCode },
    data: {
      spxStatus: 8,
      spxStatusText: SPX_ORDER_STATUS_TEXT[8],
      carrierStatus: null,
    },
  });
}

// ---------- ĐƯỜNG COOKIE TẠM THỜI (xem src/lib/spxCookieClient.ts) ----------
// Chỉ chạy khi CHƯA có app-id/app-secret chính thức NHƯNG đã cấu hình SPX_COOKIE.
// Khi API chính thức đã sẵn, nhánh này không bao giờ chạy. Luồng tạo/tra/hủy
// dùng chung gate + cách tách địa chỉ + cách tính cân nặng với đường chính thức,
// chỉ khác chỗ gọi SPX (cookie portal thay vì Open API). Các thao tác khác
// (tính phí, lấy vận đơn, sửa đơn) chỉ có trên API chính thức.
async function handleSpxCookieAction(
  action: string,
  body: any,
  order: any | null
) {
  const cfg = getSpxCookieConfig();
  if (!cfg) {
    return NextResponse.json(
      {
        success: false,
        error:
          "Chưa cấu hình SPX: cần app-id/app-secret chính thức hoặc cookie phiên SPX (SPX_COOKIE trong .env.local).",
        code: "SPX_NOT_CONFIGURED",
      },
      { status: 400 }
    );
  }

  if (action === "test") {
    const check = await spxCookieCheckSession();
    return NextResponse.json({ success: check.ok, via: "cookie", data: check });
  }

  if (!order) {
    return NextResponse.json({ success: false, error: "Không tìm thấy đơn hàng" }, { status: 404 });
  }
  // trackingNo gui len phai khop ma cua dung don: khong tra/huy/sua
  // nham van don cua don khac.
  const mismatch = spxTrackingMismatchError(order.carrierTrackingCode, body.trackingNo);
  if (mismatch) return spxConflict(mismatch);

  if (action === "fee") {
    const mutualCheck = mutualCheckForRequest(body, order, true);
    if (mutualCheck instanceof NextResponse) return mutualCheck;
    let partialDelivery = partialDeliveryForRequest(body, order, "create");
    if (partialDelivery instanceof NextResponse) return partialDelivery;
    // Ước tính phí qua portal (đường cookie) — CHẠY ĐÚNG luồng check có mã
    // giảm như khi tạo đơn thật nên phí trả về đã trừ mã (vd 11000 thay vì
    // 15000). Trước đây action này rơi xuống lỗi SPX_COOKIE_LIMITED.
    const s = await senderOrThrow();
    const d = resolveDeliverAddress(order);
    const products = await getProductsForOrderItems(order.items || []);
    const grams = await resolveWeightGrams(order, products);
    const pickupTime = nextPickupTimestamp();
    const { codAmount, isCod } = codForOrder(order);
    const items = await resolveOrderItemsWithWeight(order, products);
    const checked = await runWithPartialDeliveryFallback(
      partialDelivery,
      (allowPartialDelivery) =>
        spxCookieCheckFee(
          {
        orderCode: order.orderCode || order.code || order.id,
        customerName: order.customerName || "Khách Facebook",
        customerPhone: resolveCarrierPhone(order),
        deliverState: d.state,
        deliverCity: d.city,
        deliverDistrict: d.district,
        deliverDetail: d.detail,
        deliverOriginalAddress: d.originalAddress,
        deliverInstruction: order.printNote || order.internalNote || undefined,
        items,
        totalWeightGrams: grams,
        codAmount,
        isCod,
            allowMutualCheck: mutualCheck.value,
            allowPartialDelivery,
          },
          s,
          pickupTime
        ),
      (next) => {
        partialDelivery = next;
      }
    );
    const f = checked.fee || {};
    const estimated =
      f.estimated_shipping_fee ?? f.total_shipping_fee ?? f.basic_shipping_fee ?? 0;
    return NextResponse.json({
      success: true,
      via: "cookie",
      data: {
        estimated_shipping_fee: estimated,
        total_shipping_fee: estimated,
        basic_shipping_fee: f.basic_shipping_fee ?? estimated,
        shipping_fee_voucher: f.shipping_fee_voucher ?? checked.voucherDiscount ?? 0,
        voucher_code: checked.voucherCode || "",
        voucher_discount: checked.voucherDiscount || 0,
        ...mutualCheckResponseFields(mutualCheck.value, {
          mutual_check_service_fee: checked.mutualCheckFee,
        }),
        ...partialDeliveryResponseFields(partialDelivery.value, checked, partialDelivery.note),
      },
    });
  }

  if (action === "create") {
    const mutualCheck = mutualCheckForRequest(body, order, true);
    if (mutualCheck instanceof NextResponse) return mutualCheck;
    let partialDelivery = partialDeliveryForRequest(body, order, "create");
    if (partialDelivery instanceof NextResponse) return partialDelivery;
    const decision = decideSpxCreate(order, Date.now());
    if (decision.action === "blocked") return spxConflict(decision.error);
    if (decision.action === "in-progress") {
      return spxConflict("Đơn đang được tạo vận đơn SPX ở một yêu cầu khác, vui lòng chờ rồi tải lại.");
    }
    if (decision.action === "reconcile") {
      // Lan tao truoc ket qua chua ro: doi chieu danh sach don SPX
      // truoc, chi tao lai khi danh sach khong co van don cua don nay.
      const claim = parseSpxCreateClaim(order.carrierStatus);
      const reconciled = await reconcileSpxCreate(
        order,
        await fetchSpxOrdersForReconcile(claim?.at || Date.now())
      );
      if (reconciled) return reconciled;
    }
    const check = validateOrderForCarrier(order, { strictAddress: true });
    if (!check.ok) {
      return NextResponse.json(
        {
          success: false,
          error: `Đơn ${order.orderCode || order.code || order.id} chưa đủ thông tin để tạo vận đơn: thiếu ${check.missingLabels.join(", ")}.`,
          category: "DATA",
          code: "ORDER_DATA_INCOMPLETE",
          retryable: false,
          userAction: "Bổ sung đúng thông tin còn thiếu trên đơn rồi đẩy lại.",
          missing: check.missing,
        },
        { status: 400 }
      );
    }
    const s = await senderOrThrow();
    const d = resolveDeliverAddress(order);
    const products = await getProductsForOrderItems(order.items || []);
    const grams = await resolveWeightGrams(order, products);
    const pickupTime = nextPickupTimestamp();
    const { codAmount, isCod } = codForOrder(order);
    const items = await resolveOrderItemsWithWeight(order, products);
    // Claim truoc khi goi SPX (moi validate xong het o tren).
    const claim = await claimSpxCreate(order);
    if (claim instanceof NextResponse) return claim;
    const pushStartedAt = Date.now();
    const pushSteps: Record<string, number> = {};
    let created: Awaited<ReturnType<typeof spxCookieCreateOrder>>;
    try {
      created = await runWithPartialDeliveryFallback(
        partialDelivery,
        (allowPartialDelivery) =>
          spxCookieCreateOrder(
            {
          orderCode: order.orderCode || order.code || order.id,
          customerName: order.customerName || "Khách Facebook",
          customerPhone: resolveCarrierPhone(order),
          deliverState: d.state,
          deliverCity: d.city,
          deliverDistrict: d.district,
          deliverDetail: d.detail,
        deliverOriginalAddress: d.originalAddress,
          deliverInstruction: order.printNote || order.internalNote || undefined,
          items,
          totalWeightGrams: grams,
          codAmount,
          isCod,
              allowMutualCheck: mutualCheck.value,
              allowPartialDelivery,
            },
            s,
            pickupTime,
            (stepName, durationMs) => {
              pushSteps[stepName] = (pushSteps[stepName] || 0) + durationMs;
            }
          ),
        (next) => {
          partialDelivery = next;
        }
      );
    } catch (e) {
      await recordSpxPushAttempt(
        order.id,
        buildSpxPushAttempt({
          startedAt: pushStartedAt,
          steps: pushSteps,
          error: e,
          allowPartialDelivery: partialDelivery.value,
          allowMutualCheck: mutualCheck.value,
        })
      );
      // Only an uncertain outcome (request sent, no definite answer)
      // keeps the UNCERTAIN claim for reconciliation. Explicit SPX
      // rejections (including 120023) and pre-create validation are
      // definite: no shipment was created.
      const uncertain = isSpxUncertainOutcome(e);
      await failSpxCreate(order, claim.claimValue, !uncertain);
      if (uncertain) {
        // SPX may already have created the waybill (case 0129,
        // 15/12/2026). Reconcile against the SPX order list right
        // away instead of leaving the order stuck for manual work:
        // a unique phone + COD + claim-time match is adopted here.
        try {
          await new Promise((r) => setTimeout(r, 3000));
          const parsed = parseSpxCreateClaim(claim.claimValue);
          order.carrierStatus = formatSpxCreateClaim(
            "uncertain",
            claim.token,
            parsed?.at || Date.now()
          );
          const reconciled = await reconcileSpxCreate(
            order,
            await fetchSpxOrdersForReconcile(parsed?.at || Date.now())
          );
          if (reconciled) return reconciled;
        } catch (reconcileErr) {
          console.error("[spx create] doi chieu sau ket qua chua ro loi:", reconcileErr);
        }
      }
      throw e;
    }
    const saved = await finalizeSpxCreate(order, claim.claimValue, {
      carrierProvider: "SPX",
      carrierTrackingCode: created.trackingNo,
      carrierFee: created.fee ?? 0,
      // Ghi lựa chọn đồng kiểm đã gửi SPX (+ phí SPX trả về nếu có) vào
      // ghi chú ĐVVC của đơn, cùng lúc với mã vận đơn.
      carrierNote: mergeSpxPartialDeliveryMarker(
        mergeSpxMutualCheckMarker(
          order.carrierNote,
          mutualCheck.value,
          created.mutualCheckFee
        ),
        partialDelivery.value,
        created.partialDeliveryFee
      ),
      spxTrackingLink: created.trackingLink || "",
      spxStatus: 3,
      spxStatusText: SPX_ORDER_STATUS_TEXT[3],
    });
    if (!saved) {
      await failSpxCreate(order, claim.claimValue, false);
      return spxConflict(
        `SPX đã tạo vận đơn ${created.trackingNo} nhưng chưa lưu được vào đơn, vui lòng tải lại để đối chiếu trước khi tạo lại.`
      );
    }
    await recordSpxPushAttempt(
      order.id,
      buildSpxPushAttempt({
        startedAt: pushStartedAt,
        steps: pushSteps,
        trackingNo: created.trackingNo,
        allowPartialDelivery: partialDelivery.value,
        allowMutualCheck: mutualCheck.value,
      })
    );
    // L8 (dot Vercel 04/12): khong tra `raw` portal ve frontend.
    const { raw: _rawCreated, ...createdPublic } = created as any;
    return NextResponse.json({
      success: true,
      via: "cookie",
      data: {
        ...createdPublic,
        trackingNo: created.trackingNo,
        tracking_no: created.trackingNo,
        order_sn: created.orderSn,
        fee: created.fee,
        estimated_shipping_fee: created.fee,
        total_shipping_fee: created.fee,
        basic_shipping_fee: created.basicFee ?? created.fee,
        trackingLink: created.trackingLink,
        tracking_link: created.trackingLink,
        voucher_code: created.voucherCode || "",
        voucher_discount: created.voucherDiscount || 0,
        ...mutualCheckResponseFields(mutualCheck.value, {
          mutual_check_service_fee: created.mutualCheckFee,
        }),
        ...partialDeliveryResponseFields(partialDelivery.value, created, partialDelivery.note),
      },
    });
  }

  if (action === "track") {
    const trackingNo = order.carrierTrackingCode;
    if (!trackingNo) {
      return NextResponse.json({ success: false, error: "Đơn chưa có mã vận đơn SPX" }, { status: 400 });
    }
    const info = await spxCookieTrackOrder(trackingNo, { verifyNotFound: true });
    if (body.orderId) {
      // Đường cookie không map được mã nhóm trạng thái của portal sang mã số
      // của API chính thức nên chỉ cập nhật spxStatus khi có số; chữ trạng
      // thái thì cập nhật được từ tên nhóm/mốc hành trình của portal.
      if (typeof info.orderStatus === "number") {
        (order as any).spxStatus = info.orderStatus;
      }
      if (info.statusText) {
        (order as any).spxStatusText = info.statusText;
      }
      // Trang thai don di theo SPX (giong cron spx-tracking-refresh):
      // lay hang -> SHIPPED, giao thanh cong -> DELIVERED, hoan ->
      // RETURNED, chi khi don con dang van chuyen.
      const _spxPreviousStatus = String((order as any).status || "");
      const _spxNewStatus = resolveSpxOrderStatus(info, _spxPreviousStatus);
      if (_spxNewStatus) (order as any).status = _spxNewStatus;
      (order as any).updatedAt = new Date().toISOString();
      // Chi cap nhat trang thai SPX, khong ghi lai toan bo don/items bang
      // upsert. Loi ghi DB khong duoc lam mat ket qua hanh trinh da tra duoc.
      try {
        const updateData: Record<string, unknown> = {};
        if (typeof info.orderStatus === "number") updateData.spxStatus = info.orderStatus;
        if (info.statusText) updateData.spxStatusText = info.statusText;
        if (_spxNewStatus) updateData.status = _spxNewStatus;
        // Van don da huy tren SPX (ke ca huy tren spx.vn): danh dau ma 8
        // va go dau cho huy de don huy/xoa local duoc. Khong tu doi
        // trang thai don sang CANCELLED o day de tranh lech ton kho —
        // hoan kho xay ra khi anh huy/xoa don.
        if (spxIndicatesCancelled(info)) {
          updateData.spxStatus = 8;
          updateData.carrierStatus = null;
          (order as any).spxStatus = 8;
        }
        // Giao một phần: SPX lưu COD đã điều chỉnh (cod_amount) khác COD
        // gốc (origin_cod_amount) sau khi khách nhận một phần — cập nhật
        // COD thực thu + marker phí vào đơn, không bịa số.
        if (spxIndicatesPartialReturn(info) && typeof info.codAmount === "number") {
          updateData.codAmount = info.codAmount;
          updateData.carrierNote = mergeSpxPartialDeliveryMarker(
            order.carrierNote,
            true,
            info.partialDeliveryFee
          );
        }
        if (Object.keys(updateData).length > 0) {
          await getPrisma().order.update({
            where: { id: order.id },
            data: updateData as any,
          });
        }
      } catch (persistErr) {
        console.error("[spx track] cap nhat trang thai don loi:", persistErr);
      }
      const effectiveStatus = _spxNewStatus || String((order as any).status || "");
      if (_spxPreviousStatus === "PARTIAL_RETURN" && !isReturnStatus(effectiveStatus)) {
        await removeFalsePartialReturnHistory(getPrisma(), order as any).catch((e) =>
          console.error("[spx track] xoa lich su hoan gia loi:", e)
        );
      }
      if (isReturnStatus(effectiveStatus)) {
        await recordCustomerReturnHistory(getPrisma(), order as any, {
          status: effectiveStatus,
          returnedAt: info.returnedTime,
          reason: info.statusText || (info.reasonCode != null ? `SPX reason_code ${info.reasonCode}` : null),
          source: "SPX_SYNC",
        }).catch((e) => console.error("[spx track] ghi lich su hoan loi:", e));
      }
      // Cung fallback nhu cron refresh: hien moc SPX that trong hoi
      // thoai bang su kien he thong chong trung, ke ca khi Meta khong
      // tra noi dung tin template. Loi ghi su kien khong lam hong tra
      // cuu hanh trinh.
      try {
        await syncSpxConversationEvents(getPrisma(), {
          trackingCode: String(trackingNo),
          info,
          order,
        });
      } catch (eventErr) {
        console.error("[spx track] ghi su kien hoi thoai loi:", eventErr);
      }
    }
    // L8 (dot Vercel 04/12): khong tra `raw` portal ve frontend — raw chua
    // SDT/dia chi khach. Chi tra cac truong da map o tren.
    const { raw: _rawTrack, ...trackPublic } = info;
    return NextResponse.json({ success: true, via: "cookie", data: trackPublic });
  }

  if (action === "cancel") {
    const trackingNo = order.carrierTrackingCode;
    if (!trackingNo) {
      return NextResponse.json({ success: false, error: "Đơn chưa có mã vận đơn SPX" }, { status: 400 });
    }
    if (order.spxStatus === 8) {
      return NextResponse.json({ success: true, via: "cookie", alreadyCancelled: true, data: {} });
    }
    let result: Awaited<ReturnType<typeof spxCookieCancelOrder>>;
    try {
      result = await spxCookieCancelOrder(trackingNo, Number(body.reason) || 2);
    } catch (e) {
      await markSpxCancelPending(order);
      throw e;
    }
    const { raw: _rawCancel, ...cancelPublic } = result as any;
    if (result.failed && result.failed.length > 0) {
      await markSpxCancelPending(order);
      return NextResponse.json(
        {
          success: false,
          via: "cookie",
          cancelPending: true,
          error: `Hủy vận đơn SPX thất bại${result.raw?.message ? `: ${result.raw.message}` : ""}. Mã vận đơn vẫn còn hiệu lực, đơn chưa hủy.`,
          data: cancelPublic,
        },
        { status: 502 }
      );
    }
    await markSpxCancelled(order);
    return NextResponse.json({ success: true, via: "cookie", data: cancelPublic });
  }

  if (action === "update-partial") {
    const trackingNo = order.carrierTrackingCode;
    if (!trackingNo) {
      return NextResponse.json({ success: false, error: "Đơn chưa có mã vận đơn SPX" }, { status: 400 });
    }
    const partialDelivery = partialDeliveryForRequest(body, order, "existing");
    if (partialDelivery instanceof NextResponse) return partialDelivery;
    if (body.allowPartialDelivery === undefined && body.allow_partial_delivery === undefined) {
      return NextResponse.json(
        { success: false, error: "Chưa chọn bật hay tắt Giao một phần." },
        { status: 400 }
      );
    }
    const result = await spxCookieUpdatePartialDelivery(
      trackingNo,
      partialDelivery.value
    );
    await getPrisma().order.updateMany({
      where: { id: order.id, carrierTrackingCode: trackingNo },
      data: {
        carrierNote: mergeSpxPartialDeliveryMarker(
          order.carrierNote,
          result.allowPartialDelivery,
          result.partialDeliveryFee ??
            parseSpxPartialDeliveryMarker(order.carrierNote)?.partialDeliveryFee
        ),
      },
    });
    return NextResponse.json({
      success: true,
      via: "cookie",
      data: { ...partialDeliveryResponseFields(result.allowPartialDelivery, result) },
    });
  }

  return NextResponse.json(
    {
      success: false,
      error: `Đường cookie tạm chỉ hỗ trợ tạo đơn / tra hành trình / hủy đơn / kiểm tra phiên. Thao tác "${action}" cần API chính thức SPX.`,
      code: "SPX_COOKIE_LIMITED",
      category: "CONFIG",
      retryable: false,
      userAction: "Thao tác này cần API chính thức SPX; đường cookie chỉ tạo/tra/hủy vận đơn.",
    },
    { status: 400 }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = body.action;

    // Cau hinh SPX (khong can don hang): luu / doc dia chi lay hang cua
    // shop. Duong cookie chi can sender (khong can key chinh thuc) nen
    // phai cho luu sender rieng; dat truoc nhanh cookie de luon chay.
    if (action === "status") {
      return NextResponse.json({ success: true, data: { spx: await publicSpxConfig() } });
    }
    if (action === "save-config") {
      const s = (body.sender || {}) as any;
      // Địa chỉ kho/lấy hàng SPX lưu riêng tại đây, tách khỏi địa chỉ
      // in trên nhãn và địa chỉ kho GV01.
      const sender = {
        name: String(s.name || "").trim(),
        phone: String(s.phone || "").trim(),
        state: String(s.state || "").trim(),
        city: String(s.city || "").trim(),
        district: String(s.district || "").trim(),
        detailAddress: String(s.detailAddress || "").trim(),
      };
      if (!sender.name || !sender.phone || !sender.state || !sender.city || !sender.detailAddress) {
        return NextResponse.json(
          {
            success: false,
            error: "Chưa đủ địa chỉ kho/lấy hàng SPX: cần tên người gửi, SĐT, tỉnh, xã/phường (địa chỉ mới) hoặc quận/huyện + xã/phường (địa chỉ cũ), và số nhà/đường.",
          },
          { status: 400 }
        );
      }
      const saved = await saveSpxConfig({
        sender,
        ...(body.payer === "SHOP" || body.payer === "CUSTOMER" ? { payer: body.payer } : {}),
      });
      if (!saved) {
        return NextResponse.json({ success: false, error: "Không lưu được cấu hình SPX." }, { status: 500 });
      }
      return NextResponse.json({ success: true, data: { spx: await publicSpxConfig() } });
    }

    // Chi tai 1 don theo body.orderId (khong tai toan bo bang don nhu
    // truoc). Action khong can don (status/save-config/test) da tra ve
    // o tren; action can don ma thieu orderId thi order = null -> 404.
    const order = body.orderId ? await getSingleOrder(body.orderId) : null;

    // Đường cookie tạm thời: chỉ khi đã cấu hình SPX_COOKIE mà chưa có API
    // chính thức. Khi không có cookie thì nhánh này không tốn gì (đọc env).
    if (getSpxCookieConfig()) {
      const officialCfg = await getSpxConfig();
      const officialReady = !!(officialCfg?.appId && officialCfg?.appSecret);
      if (!officialReady) {
        try {
          return await handleSpxCookieAction(action, body, order);
        } catch (e: any) {
          if (e instanceof SpxCookieSessionExpiredError) {
            return NextResponse.json(
              { success: false, error: e.message, code: e.code, via: "cookie" },
              { status: 401 }
            );
          }
          if (e instanceof SpxCookieNotConfiguredError) {
            return NextResponse.json(
              { success: false, error: e.message, code: e.code, via: "cookie" },
              { status: 400 }
            );
          }
          if (e instanceof SpxCookieNotFoundError) {
            return NextResponse.json(
              { success: false, error: e.message, code: e.code, via: "cookie" },
              { status: 404 }
            );
          }
          throw e;
        }
      }
    }

    if (action === "test") {
      // Kiểm tra kết nối bằng một lệnh chỉ đọc: tính phí mẫu giao nội tỉnh.
      const s = await senderOrThrow();
      const data = await spxCheckFee({
        pickupState: s.state,
        pickupCity: s.city,
        pickupDistrict: s.district,
        deliverState: s.state,
        deliverCity: s.city,
        deliverDistrict: s.district,
        weightKg: 0.5,
        isCod: false,
        parcelCategory: 1,
      });
      return NextResponse.json({ success: true, data });
    }

    if (!order) {
      return NextResponse.json({ success: false, error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }
    const mismatch = spxTrackingMismatchError(order.carrierTrackingCode, body.trackingNo);
    if (mismatch) return spxConflict(mismatch);

    if (action === "fee") {
      const mutualCheck = mutualCheckForRequest(body, order, true);
      if (mutualCheck instanceof NextResponse) return mutualCheck;
      let partialDelivery = partialDeliveryForRequest(body, order, "create");
      if (partialDelivery instanceof NextResponse) return partialDelivery;
      const s = await senderOrThrow();
      const d = resolveDeliverAddress(order);
      const grams = await resolveWeightGrams(order, await getProductsForOrderItems(order.items || []));
      const { codAmount, isCod } = codForOrder(order);
      // API tính phí chính thức hiện dùng không có trường đồng kiểm nên
      // không bịa trường gửi đi; chỉ trả lại lựa chọn + phí đồng kiểm
      // nếu SPX tự trả trong kết quả.
      const data = await spxCheckFee({
        pickupState: s.state,
        pickupCity: s.city,
        pickupDistrict: s.district,
        deliverState: d.state,
        deliverCity: d.city,
        deliverDistrict: d.district,
        weightKg: grams / 1000,
        isCod,
        parcelCategory: parcelCategoryByWeight(grams / 1000),
      });
      return NextResponse.json({
        success: true,
        data: { ...data, ...mutualCheckResponseFields(mutualCheck.value, data), ...partialDeliveryResponseFields(partialDelivery.value, data, partialDelivery.note) },
      });
    }

    if (action === "create") {
      const mutualCheck = mutualCheckForRequest(body, order, true);
      if (mutualCheck instanceof NextResponse) return mutualCheck;
      let partialDelivery = partialDeliveryForRequest(body, order, "create");
      if (partialDelivery instanceof NextResponse) return partialDelivery;
      const decision = decideSpxCreate(order, Date.now());
      if (decision.action === "blocked") return spxConflict(decision.error);
      if (decision.action === "in-progress") {
        return spxConflict("Đơn đang được tạo vận đơn SPX ở một yêu cầu khác, vui lòng chờ rồi tải lại.");
      }
      if (decision.action === "reconcile") {
        // API chinh thuc khong co danh sach don trong client hien tai:
        // doi chieu bang tra phi theo order_id (ma don da gui luc tao).
        // Co tracking_no thi nhan; SPX bao loi (khong co don) thi tao
        // lai; tra thanh cong ma khong co ma thi mo ho, khong tao lai.
        try {
          const feeInfo: any = await spxGetOrderFee({
            orderId: order.orderCode || order.code || order.id,
          });
          const foundTracking = feeInfo?.tracking_no || feeInfo?.trackingNo || "";
          if (foundTracking) {
            const reconciled = await reconcileSpxCreate(order, [
              {
                order_info: {
                  spx_tn: foundTracking,
                  order_id: order.orderCode || order.code || order.id,
                },
              },
            ]);
            if (reconciled) return reconciled;
          }
          return spxConflict(
            "Lần tạo vận đơn trước kết quả chưa rõ và SPX chưa xác nhận được mã vận đơn, cần kiểm tra trên SPX trước khi tạo lại để tránh trùng vận đơn."
          );
        } catch (e) {
          if (!(e instanceof SpxApiError)) throw e;
          // SPX xac nhan khong co don theo order_id: duoc tao lai.
        }
      }
      const check = validateOrderForCarrier(order, { strictAddress: true });
      if (!check.ok) {
        return NextResponse.json(
          {
            success: false,
            error: `Đơn ${order.orderCode || order.code || order.id} chưa đủ thông tin để tạo vận đơn: thiếu ${check.missingLabels.join(", ")}.`,
            missing: check.missing,
          },
          { status: 400 }
        );
      }
      const s = await senderOrThrow();
      const d = resolveDeliverAddress(order);
      const products = await getProductsForOrderItems(order.items || []);
      const grams = await resolveWeightGrams(order, products);
      const pickupTime = nextPickupTimestamp();
      const { codAmount, isCod } = codForOrder(order);
      const items = await resolveOrderItemsWithWeight(order, products);
      const claim = await claimSpxCreate(order);
      if (claim instanceof NextResponse) return claim;
      let created: Awaited<ReturnType<typeof spxCreateOrder>>;
      try {
        created = await runWithPartialDeliveryFallback(
          partialDelivery,
          (allowPartialDelivery) =>
            spxCreateOrder({
          orderCode: order.orderCode || order.code || order.id,
          customerName: order.customerName || "Khách Facebook",
          customerPhone: resolveCarrierPhone(order),
          deliverState: d.state,
          deliverCity: d.city,
          deliverDistrict: d.district,
          deliverDetail: d.detail,
        deliverOriginalAddress: d.originalAddress,
          deliverInstruction: order.printNote || order.internalNote || undefined,
          items,
          totalWeightGrams: grams,
          codAmount,
          isCod,
              allowMutualCheck: mutualCheck.value,
              allowPartialDelivery,
            }, pickupTime),
          (next) => {
            partialDelivery = next;
          }
        );
      } catch (e) {
        // Explicit SPX rejection = definite, no shipment created.
        // Timeout/network/missing confirmation = uncertain, keep the
        // UNCERTAIN claim so the next attempt reconciles first.
        await failSpxCreate(order, claim.claimValue, !isSpxApiUncertainOutcome(e));
        throw e;
      }
      const saved = await finalizeSpxCreate(order, claim.claimValue, {
        carrierProvider: "SPX",
        carrierTrackingCode: created.tracking_no,
        carrierFee:
          created.estimated_shipping_fee ?? created.total_shipping_fee ?? created.basic_shipping_fee ?? 0,
        carrierNote: mergeSpxPartialDeliveryMarker(
          mergeSpxMutualCheckMarker(
            order.carrierNote,
            mutualCheck.value,
            extractSpxMutualCheckFee(created)
          ),
          partialDelivery.value,
          extractSpxPartialDeliveryFee(created)
        ),
        spxTrackingLink: created.tracking_link || "",
        spxStatus: 3,
        spxStatusText: SPX_ORDER_STATUS_TEXT[3],
      });
      if (!saved) {
        await failSpxCreate(order, claim.claimValue, false);
        return spxConflict(
          `SPX đã tạo vận đơn ${created.tracking_no} nhưng chưa lưu được vào đơn, vui lòng tải lại để đối chiếu trước khi tạo lại.`
        );
      }
      return NextResponse.json({
        success: true,
        data: { ...created, ...mutualCheckResponseFields(mutualCheck.value, created), ...partialDeliveryResponseFields(partialDelivery.value, created, partialDelivery.note) },
      });
    }

    if (action === "track") {
      const trackingNo = order.carrierTrackingCode;
      if (!trackingNo) {
        return NextResponse.json({ success: false, error: "Đơn chưa có mã vận đơn SPX" }, { status: 400 });
      }
      const list = await spxTrackOrders([trackingNo]);
      const info = list[0];
      if (!info) {
        return NextResponse.json({ success: false, error: "SPX không trả về hành trình cho mã này" }, { status: 404 });
      }
      if (body.orderId && typeof info.order_status === "number") {
        (order as any).spxStatus = info.order_status;
        (order as any).spxStatusText =
          SPX_ORDER_STATUS_TEXT[info.order_status] || `Trạng thái ${info.order_status}`;
        (order as any).updatedAt = new Date().toISOString();
        try {
          await getPrisma().order.update({
            where: { id: order.id },
            data: {
              spxStatus: info.order_status,
              spxStatusText: (order as any).spxStatusText,
            },
          });
        } catch (persistErr) {
          console.error("[spx track] cap nhat trang thai don loi:", persistErr);
        }
      }
      return NextResponse.json({ success: true, data: info });
    }

    if (action === "cancel") {
      const trackingNo = order.carrierTrackingCode;
      if (!trackingNo) {
        return NextResponse.json({ success: false, error: "Đơn chưa có mã vận đơn SPX" }, { status: 400 });
      }
      if (order.spxStatus === 8) {
        return NextResponse.json({ success: true, alreadyCancelled: true, data: {} });
      }
      let result: Awaited<ReturnType<typeof spxCancelOrder>>;
      try {
        result = await spxCancelOrder(trackingNo, Number(body.reason) || 2);
      } catch (e) {
        await markSpxCancelPending(order);
        throw e;
      }
      await markSpxCancelled(order);
      return NextResponse.json({ success: true, data: result });
    }

    if (action === "waybill") {
      const trackingNo = order.carrierTrackingCode;
      if (!trackingNo) {
        return NextResponse.json({ success: false, error: "Đơn chưa có mã vận đơn SPX" }, { status: 400 });
      }
      const result = await spxGetWaybill(trackingNo);
      return NextResponse.json({ success: true, data: result });
    }

    if (action === "order-fee") {
      const data = await spxGetOrderFee({
        orderId: order.orderCode || order.code || undefined,
        trackingNo: order.carrierTrackingCode || undefined,
      });
      return NextResponse.json({ success: true, data });
    }

    if (action === "update") {
      // Vận đơn đã tạo: giữ đồng kiểm như lúc tạo (marker trên đơn);
      // đơn cũ chưa ghi lựa chọn thì giữ TẮT, không tự bật khi sửa COD.
      // Client vẫn đổi được bằng cách gửi allowMutualCheck rõ ràng.
      const mutualCheck = mutualCheckForRequest(body, order, false);
      if (mutualCheck instanceof NextResponse) return mutualCheck;
      const partialDelivery = partialDeliveryForRequest(body, order, "existing");
      if (partialDelivery instanceof NextResponse) return partialDelivery;
      // Sửa đơn qua Update V2: phải gửi đủ toàn bộ thông tin đơn (trường nào thiếu
      // sẽ bị ghi đè thành 0), nên xây lại payload từ đơn FB CRM rồi áp thay đổi.
      // Sau khi sửa, vận đơn cần in lại (needReprintAwb).
      const trackingNo = order.carrierTrackingCode;
      if (!trackingNo) {
        return NextResponse.json({ success: false, error: "Đơn chưa có mã vận đơn SPX" }, { status: 400 });
      }
      if (!["WAITING_SHIPPER", "SHIPPED"].includes(order.status) || order.spxStatus === 8) {
        return spxConflict("Đơn ở trạng thái này không sửa vận đơn SPX được nữa.");
      }
      const config = await getSpxConfig();
      const s = await senderOrThrow();
      const d = resolveDeliverAddress(order);
      const products = await getProductsForOrderItems(order.items || []);
      const grams = await resolveWeightGrams(order, products);
      const items = await resolveOrderItemsWithWeight(order, products);
      const itemNames = items.map((it: any) => `${it.name} x${it.quantity}`).join(", ");
      const newCod = body.codAmount !== undefined ? Number(body.codAmount) : Number(order.codAmount || 0);
      const codError = validateSpxCodAmount(newCod, order.totalAmount);
      if (codError) throw new Error(codError);
      if (body.isCod === false && newCod > 0) {
        throw new Error("Số tiền thu hộ COD vẫn lớn hơn 0 nên không thể tắt thu hộ. Đặt COD về 0 nếu khách đã thanh toán đủ.");
      }
      const newIsCod = newCod > 0;
      const result = await spxUpdateOrderV2({
        trackingNo,
        orderId: order.orderCode || order.code || order.id,
        sender: s,
        deliver: {
          name: body.deliverName || order.customerName || "Khách Facebook",
          phone: body.deliverPhone || order.customerPhone || "",
          state: body.deliverState || d.state,
          city: body.deliverCity || d.city,
          district: body.deliverDistrict || d.district,
          detailAddress: body.deliverDetail || d.originalAddress,
          instruction: order.printNote || order.internalNote || undefined,
        },
        parcelWeightKg: grams / 1000,
        parcelItemName: itemNames || "Hàng hóa",
        parcelItemQuantity: items.reduce((sum: number, it: any) => sum + it.quantity, 0),
        itemList: items,
        paymentRole: config?.payer === "SHOP" ? 1 : 2,
        codCollection: newIsCod ? 1 : 0,
        codAmount: newCod,
        pickupTime:
          typeof order.spxPickupTime === "number" ? order.spxPickupTime : nextPickupTimestamp(),
        allowMutualCheck: mutualCheck.value,
        allowPartialDelivery: partialDelivery.value,
      });
      await getPrisma().order.updateMany({
        where: { id: order.id, carrierTrackingCode: trackingNo },
        data: {
          ...(body.codAmount !== undefined ? { codAmount: newCod } : {}),
          carrierNote: mergeSpxPartialDeliveryMarker(
            mergeSpxMutualCheckMarker(
              order.carrierNote,
              mutualCheck.value,
              extractSpxMutualCheckFee(result) ??
                parseSpxMutualCheckMarker(order.carrierNote)?.mutualCheckFee
            ),
            partialDelivery.value,
            extractSpxPartialDeliveryFee(result) ??
              parseSpxPartialDeliveryMarker(order.carrierNote)?.partialDeliveryFee
          ),
        },
      });
      return NextResponse.json({
        success: true,
        data: { ...result, ...mutualCheckResponseFields(mutualCheck.value, result), ...partialDeliveryResponseFields(partialDelivery.value, result) },
        needReprintAwb: true,
      });
    }

    return NextResponse.json({ success: false, error: "Action không hỗ trợ" }, { status: 400 });
  } catch (error: any) {
    const classified = classifySpxPushError(error);
    console.error("[spx] loi xu ly:", classified.category, classified.code, classified.message);
    return NextResponse.json(spxPushErrorBody(error), { status: classified.status });
  }
}
