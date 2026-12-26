import crypto from "crypto";
import { getSpxConfig, type SpxCarrierConfig, type SpxSenderInfo } from "./spxConfig";
import {
  AmbiguousLegacyAddressError,
  convertLegacyAddress,
  splitLegacyAddressDetailRoute,
  tokenContainsAddressPhrase,
} from "./vietnamAddressConversion";
import {
  findNewWard,
  newProvinceCodeFromDisplay,
} from "./vietnamAddressGazetteerNew";
import { effectiveSpxPartialDelivery } from "./spxPartialDelivery";

// Client SPX Open API — CHỈ chạy phía server (dùng Secret Key + App Secret).
// Tài liệu: SPX Open API, trang Create Order 1.2 (cập nhật 16/07/2026).
// Host: Live https://open-api.spx.com.vn, thử nghiệm https://test-stable.spx.com.vn.
// Mọi API đều POST, Content-Type application/JSON, UTF-8.
// Trả về chung: { ret_code, message, data }; ret_code = 0 là thành công.

const LIVE_HOST = "https://open-api.spx.com.vn";
const TEST_HOST = "https://test-stable.spx.com.vn";

export class SpxApiError extends Error {
  retCode: number;
  debugMsg?: string;
  // True when a mutating request was sent but no definite answer came
  // back (timeout / network / 5xx or non-JSON without ret_code / a
  // success envelope with no confirmation record for the shipment).
  // SPX may already have processed it; reconcile before retrying.
  uncertain?: boolean;
  code?: string;
  constructor(
    retCode: number,
    message: string,
    debugMsg?: string,
    opts?: { uncertain?: boolean; code?: string }
  ) {
    super(message);
    this.retCode = retCode;
    this.debugMsg = debugMsg;
    this.uncertain = opts?.uncertain;
    this.code = opts?.code;
  }
}

export function isSpxApiUncertainOutcome(error: unknown): boolean {
  return Boolean((error as { uncertain?: boolean } | null)?.uncertain);
}

function uncertainSpxError(message: string): SpxApiError {
  return new SpxApiError(0, message, undefined, {
    uncertain: true,
    code: "SPX_OUTCOME_UNKNOWN",
  });
}

// Paths that change SPX state. A timeout/network failure on these is
// an uncertain outcome; on read/check paths it is a plain failure.
const SPX_MUTATING_PATHS = new Set([
  "/open/api/v1/order/batch_create_order",
  "/open/api/v1/order/cancel_order",
  "/open/api/v1/order/update_order",
  "/open/api/v2/order/update_order",
]);

/**
 * Only report cancel/update success when the response carries a record
 * matching this shipment. A matching fail_list entry is a definite
 * failure; no matching record at all is an uncertain outcome.
 */
export function assertSpxShipmentConfirmed(
  data: any,
  trackingNo: string,
  actionLabel: string
): any {
  const matches = (row: any) =>
    Boolean(row) &&
    (String(row?.tracking_no || "") === trackingNo ||
      String(row?.spx_tn || "") === trackingNo);
  const failList = Array.isArray(data?.fail_list) ? data.fail_list : [];
  const failedRow = failList.find(matches) || (failList.length === 1 ? failList[0] : undefined);
  if (failedRow) {
    throw new SpxApiError(
      failedRow.ret_code || 4000,
      failedRow.message || `${actionLabel} SPX thất bại`,
      failedRow.debug_msg
    );
  }
  const candidates = [
    data,
    data?.order,
    ...(Array.isArray(data?.orders) ? data.orders : []),
    ...(Array.isArray(data?.list) ? data.list : []),
    ...(Array.isArray(data?.update_order_result_list)
      ? data.update_order_result_list
      : []),
  ];
  const confirmed = candidates.find(matches);
  if (!confirmed) {
    throw uncertainSpxError(
      `SPX không trả về bản ghi xác nhận ${actionLabel} cho vận đơn ${trackingNo} nên chưa rõ kết quả. Kiểm tra lại trên SPX trước khi thử lại.`
    );
  }
  return confirmed;
}

export const SPX_ORDER_STATUS_TEXT: Record<number, string> = {
  1: "Đang chờ xử lý",
  2: "Đang xử lý",
  3: "Đang chờ lấy hàng",
  4: "Đang chờ giao hàng",
  5: "Đang giao hàng",
  6: "Đang chờ giao lại",
  7: "Đã giao hàng",
  8: "Đã hủy",
  9: "Đang chờ hoàn hàng",
  10: "Đã hoàn hàng",
  11: "Đã giao lại",
  12: "Chờ xác nhận hủy",
  13: "Đang chờ lấy lại hàng",
};

// SĐT VN theo tài liệu SPX V2: tối đa 9 chữ số, phải là số (VD: 912345678) —
// tức dạng bỏ số 0 đầu. Chuẩn hóa: chỉ giữ chữ số, bỏ đầu 84 hoặc 0 nếu có.
export function normalizeVnPhone(phone: string): string {
  let d = (phone || "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("84")) d = d.slice(2);
  else if (d.length === 10 && d.startsWith("0")) d = d.slice(1);
  return d;
}

// JSON với key sắp xếp tăng dần theo ASCII (đệ quy) — phục vụ tính check-sign.
function sortedJson(value: any): string {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const keys = Object.keys(value)
      .filter((k) => value[k] !== undefined && value[k] !== null)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${sortedJson(value[k])}`).join(",")}}`;
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  return String(value);
}

// check-sign = MD5(signStr + app_secret), signStr = các cặp [key,value] nối nhau,
// key sắp xếp tăng dần theo ASCII, loại bỏ check-sign. Giá trị object/list chuyển
// thành chuỗi JSON với key đã sắp xếp. Giả định theo tài liệu: ký trên TẤT CẢ tham
// số (header app-id/timestamp/random-num + toàn bộ body, kể cả user_id/user_secret),
// vì bước 3 của tài liệu chỉ có ý nghĩa khi body (chứa orders dạng list object)
// tham gia vào chữ ký. Nếu SPX trả 1005 SignError thì thử phương án chỉ ký header.
function computeCheckSign(params: Record<string, any>, appSecret: string): string {
  const keys = Object.keys(params)
    .filter((k) => k !== "check-sign" && params[k] !== undefined && params[k] !== null)
    .sort();
  let signStr = "";
  for (const k of keys) {
    const v = params[k];
    const vStr =
      typeof v === "object"
        ? sortedJson(v)
        : typeof v === "boolean"
          ? (v ? "true" : "false")
          : String(v);
    signStr += `[${k},${vStr}]`;
  }
  return crypto.createHash("md5").update(signStr + appSecret, "utf8").digest("hex");
}

async function requireConfig(): Promise<SpxCarrierConfig> {
  const config = await getSpxConfig();
  if (!config) throw new Error("Chưa cấu hình SPX (vào Cài đặt → Đối tác vận chuyển → SPX).");
  if (!config.appId || !config.appSecret) {
    throw new Error(
      "Chưa có app-id / app-secret của SPX (lấy ở trang quản trị ứng dụng trên nền tảng mở SPX, khác với Mã User / Secret Key trong Hồ sơ Shop)."
    );
  }
  return config;
}

async function spxPost(path: string, body: Record<string, any>): Promise<any> {
  const config = await requireConfig();
  const userId = Number(config.userCode);
  if (!Number.isInteger(userId)) {
    throw new Error("Mã User SPX phải là số (user_id dạng integer theo tài liệu).");
  }
  const host = config.useTestHost ? TEST_HOST : LIVE_HOST;
  const timestamp = Math.floor(Date.now() / 1000);
  // random-num: số nguyên có dấu 64-bit.
  const randomNum = Math.floor(Math.random() * Number.MAX_SAFE_INTEGER);
  const appId = Number(config.appId);
  if (!Number.isInteger(appId)) {
    throw new Error("app-id SPX phải là số.");
  }

  const fullBody = { user_id: userId, user_secret: config.secretKey, ...body };
  const signParams = { "app-id": appId, "random-num": randomNum, timestamp, ...fullBody };
  const checkSign = computeCheckSign(signParams, config.appSecret);

  const mutating = SPX_MUTATING_PATHS.has(path);
  let res: Response;
  try {
    res = await fetch(`${host}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/JSON",
        "app-id": String(appId),
        "check-sign": checkSign,
        timestamp: String(timestamp),
        "random-num": String(randomNum),
      },
      body: JSON.stringify(fullBody),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e: any) {
    const timedOut = e?.name === "TimeoutError" || e?.name === "AbortError";
    if (mutating) {
      throw uncertainSpxError(
        `Chưa rõ SPX đã xử lý yêu cầu hay chưa (${timedOut ? "hết thời gian chờ" : "lỗi mạng"} sau khi đã gửi). Kiểm tra lại trên SPX trước khi thử lại để tránh trùng vận đơn.`
      );
    }
    throw new Error(
      `Không gọi được SPX: ${timedOut ? "hết thời gian chờ" : e.message || e}`
    );
  }
  let json: any;
  try {
    json = await res.json();
  } catch {
    if (mutating) {
      throw uncertainSpxError(
        `Chưa rõ SPX đã xử lý yêu cầu hay chưa (SPX trả HTTP ${res.status} không phải JSON). Kiểm tra lại trên SPX trước khi thử lại.`
      );
    }
    throw new Error(`SPX trả về không phải JSON (HTTP ${res.status}).`);
  }
  if (json.ret_code !== 0) {
    if (mutating && res.status >= 500 && json.ret_code === undefined) {
      throw uncertainSpxError(
        `Chưa rõ SPX đã xử lý yêu cầu hay chưa (SPX trả HTTP ${res.status} không kèm mã lỗi rõ ràng). Kiểm tra lại trên SPX trước khi thử lại.`
      );
    }
    throw new SpxApiError(json.ret_code, json.message || "SPX báo lỗi", undefined);
  }
  return json.data;
}

// ---------- Tạo đơn ----------

export interface SpxCreateItem {
  name: string;
  sku?: string;
  variantId?: string;
  productId?: string;
  weightGrams: number;
  price: number;
  quantity: number;
}

export interface SpxCreateInput {
  orderCode: string;
  customerName: string;
  customerPhone: string;
  deliverState: string; // tỉnh
  deliverCity: string; // quận/huyện
  deliverDistrict: string; // phường/xã (address_version 0: Province/District/Ward)
  deliverDetail: string; // số nhà, đường
  // Toàn bộ địa chỉ gốc đã điền; trường tách chỉ để định tuyến nội bộ.
  deliverOriginalAddress?: string;
  deliverInstruction?: string;
  items: SpxCreateItem[];
  totalWeightGrams: number;
  codAmount: number;
  isCod: boolean;
  // Đồng kiểm SPX (allow_mutual_check): mặc định BẬT khi không truyền —
  // khách xem ngoại quan/số lượng, không mở seal, không thử hàng.
  // Chỉ tắt khi truyền rõ false. allow_try_on luôn 0 (gia vị có seal).
  allowMutualCheck?: boolean;
  // Giao một phần SPX (allow_partial_delivery): mặc định BẬT khi tạo
  // vận đơn mới, chỉ tắt khi truyền rõ false; đơn tổng số lượng <= 1
  // tự tắt vì SPX chỉ nhận bưu gửi nhiều hơn 1 sản phẩm.
  allowPartialDelivery?: boolean;
}

// Chuan hoa cap dia chi cho API SPX: dia chi cu 3 cap giu
// state=tinh, city=huyen, district=xa, address_version=0. Dia chi moi
// 2 cap (city trong, district=phuong/xa) phai gui city=phuong/xa,
// district trong, address_version=2; gui version 0 voi city trong se
// bi SPX hieu sai cap. Ten tinh phai day du ("Thanh pho Ho Chi Minh"),
// khong dung dang rut gon "TP. Ho Chi Minh" (SPX tra location not found).
export function normalizeSpxOfficialAddress(input: {
  state: string;
  city?: string;
  district?: string;
}): { state: string; city: string; district: string; addressVersion: 0 | 2 } {
  const state = (input.state || "")
    .trim()
    .replace(/^TP\.?\s+/i, "Thành phố ");
  const city = (input.city || "").trim();
  const district = (input.district || "").trim();
  if (!city && district) {
    return { state, city: district, district: "", addressVersion: 2 };
  }
  return { state, city, district, addressVersion: 0 };
}

function joinOfficialDetail(parts: string[]): string {
  const out: string[] = [];
  for (const part of parts) {
    const t = (part || "").trim();
    if (!t) continue;
    if (out.length && tokenContainsAddressPhrase(out.join(", "), t)) continue;
    out.push(t);
  }
  return out.join(", ");
}

export function validateSpxItems(items: SpxCreateItem[]): void {
  if (!items.length) {
    throw new Error("Đơn chưa có sản phẩm nên chưa đẩy được SPX. Thêm sản phẩm rồi đẩy lại.");
  }
  const names = new Set<string>();
  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new Error(`Sản phẩm "${item.name}" có số lượng không hợp lệ (${item.quantity}). Số lượng phải là số nguyên dương.`);
    }
    if (!Number.isFinite(item.weightGrams) || item.weightGrams <= 0) {
      throw new Error(`Sản phẩm "${item.name}" chưa có cân nặng nên chưa đẩy được SPX. Bổ sung cân nặng biến thể rồi đẩy lại.`);
    }
    if (!Number.isFinite(item.price) || item.price < 0) {
      throw new Error(`Sản phẩm "${item.name}" có giá không hợp lệ. Kiểm tra lại giá bán/giảm giá rồi đẩy lại.`);
    }
    if (names.has(item.name)) {
      throw new Error(`Tên món SPX "${item.name}" bị trùng trong payload. Đây là lỗi đóng gói biến thể của app; kiểm tra SKU/biến thể rồi đẩy lại.`);
    }
    names.add(item.name);
  }
}

/**
 * Official API has no fuzzy address endpoint, so it must not silently
 * lose the anti-wrong-route layer when app keys are configured. Old
 * addresses are proven through the same legacy conversion as cookie
 * mode; split/contradictory/unknown addresses block with a concrete
 * data error instead of being sent for SPX to guess. Display fields
 * keep the entered old address; conversion is proof only.
 */
export function validateSpxOfficialRouteAddress(
  input: {
    state: string;
    city?: string;
    district?: string;
    detailAddress?: string;
    detail?: string;
    originalAddress?: string;
  },
  role: "lấy hàng" | "nhận hàng"
): { state: string; city: string; district: string; addressVersion: 0 | 2 } {
  const state = (input.state || "").trim().replace(/^TP\.?\s+/i, "Thành phố ");
  const city = (input.city || "").trim();
  const district = (input.district || "").trim();
  let province = state;
  let districtName = "";
  let ward = "";
  if (city && district) {
    districtName = city;
    ward = district;
  } else if (district) {
    ward = district;
  } else if (city) {
    const newProvinceCode = newProvinceCodeFromDisplay(state);
    if (newProvinceCode && findNewWard(newProvinceCode, city)) ward = city;
    else districtName = city;
  }
  if (!province || !ward) {
    throw new Error(
      `Địa chỉ ${role} chưa đủ tỉnh và xã/phường để đẩy SPX. Kiểm tra lại địa chỉ ${role} rồi đẩy lại.`
    );
  }
  try {
    const converted = convertLegacyAddress({
      province,
      district: districtName,
      ward,
    });
    if (!converted) {
      throw new Error(
        `Địa chỉ ${role} "${[ward, districtName, province].filter(Boolean).join(", ")}" không khớp tuyến tỉnh/xã đã chứng minh được. App đã chặn đẩy để tránh sai tuyến; kiểm tra lại xã/phường, quận/huyện và tỉnh, hoặc nhập địa chỉ mới 2 cấp.`
      );
    }
  } catch (e) {
    if (e instanceof AmbiguousLegacyAddressError) {
      const detailRoute = splitLegacyAddressDetailRoute({
        province,
        district: districtName,
        ward,
        detail: input.detail || input.detailAddress,
        originalAddress: input.originalAddress,
      });
      if (!detailRoute) {
        throw new Error(
          `Địa chỉ ${role} "${[ward, districtName, province].filter(Boolean).join(", ")}" thuộc phường/xã cũ bị chia nên API chính thức SPX không tự chọn tuyến an toàn được. Nhập địa chỉ mới 2 cấp theo số nhà/đường rồi đẩy lại.`
        );
      }
    } else {
      throw e;
    }
  }
  return normalizeSpxOfficialAddress({ state, city, district });
}

// Giờ lấy hàng mặc định: 10:00 sáng ngày hôm sau (giờ máy chủ, tức giờ shop).
// Route tạo đơn lưu lại giá trị này vào đơn để lúc sửa đơn V2 gửi lại đúng giờ gốc.
export function nextPickupTimestamp(): number {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 10, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

export function uniqueSpxOfficialOrderId(orderCode: string): string {
  const base = String(orderCode || "order").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 16) || "order";
  return `${base}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`.slice(0, 32);
}

export function buildSpxOrderPayload(
  input: SpxCreateInput,
  config: SpxCarrierConfig,
  pickupTime?: number
) {
  const sender = config.sender;
  if (!sender || !sender.name || !sender.phone || !sender.state || !sender.city || !sender.detailAddress) {
    throw new Error("Chưa nhập đủ địa chỉ kho/lấy hàng của shop trong cấu hình người gửi SPX.");
  }
  if (!input.totalWeightGrams || input.totalWeightGrams <= 0) {
    throw new Error("Đơn chưa có cân nặng nên chưa tạo được vận đơn SPX.");
  }
  validateSpxItems(input.items);
  const senderAddress = validateSpxOfficialRouteAddress(sender, "lấy hàng");
  const deliverAddress = validateSpxOfficialRouteAddress(
    {
      state: input.deliverState,
      city: input.deliverCity,
      district: input.deliverDistrict,
      detail: input.deliverDetail,
      originalAddress: input.deliverOriginalAddress,
    },
    "nhận hàng"
  );
  const itemNames = input.items.map((it) => `${it.name} x${it.quantity}`).join(", ").slice(0, 256);
  const senderOriginal = joinOfficialDetail([
    sender.detailAddress,
    sender.district || "",
    sender.city,
    sender.state,
  ]);
  const useCod = Number(input.codAmount || 0) > 0;
  const payload: any = {
    order_id: uniqueSpxOfficialOrderId(input.orderCode),
    base_info: { service_type: 1 },
    sender_info: {
      sender_state: senderAddress.state,
      sender_city: senderAddress.city,
      sender_district: senderAddress.district,
      sender_name: sender.name,
      sender_phone: normalizeVnPhone(sender.phone),
      sender_detail_address: senderOriginal,
      sender_address_version: senderAddress.addressVersion,
    },
    fulfillment_info: {
      payment_role: config.payer === "SHOP" ? 1 : 2,
      cod_collection: useCod ? 1 : 0,
      cod_amount: useCod ? Math.round(input.codAmount) : 0,
      high_value_processing_collection: 0,
      collect_type: 1,
      pickup_time: pickupTime ?? nextPickupTimestamp(),
      allow_mutual_check: input.allowMutualCheck === false ? 0 : 1,
      allow_try_on: 0,
      allow_partial_delivery: effectiveSpxPartialDelivery(input.allowPartialDelivery, input.items) ? 1 : 0,
      rider_call_before_partial_delivery: 1,
    },
    deliver_info: {
      deliver_state: deliverAddress.state,
      deliver_city: deliverAddress.city,
      deliver_district: deliverAddress.district,
      deliver_name: input.customerName,
      deliver_phone: normalizeVnPhone(input.customerPhone),
      deliver_detail_address: input.deliverOriginalAddress || input.deliverDetail,
      ...(input.deliverInstruction ? { deliver_instruction: input.deliverInstruction.slice(0, 256) } : {}),
      deliver_address_version: deliverAddress.addressVersion,
    },
    parcel_info: {
      parcel_weight: input.totalWeightGrams / 1000,
      parcel_item_name: itemNames || "Hàng hóa",
      parcel_item_quantity: input.items.reduce((s, it) => s + it.quantity, 0),
      item_list: input.items.map((it) => ({
        item_name: it.name,
        ...(it.sku ? { item_code: it.sku } : {}),
        item_weight: String(Math.round(it.weightGrams)),
        item_price: String(Math.round(it.price)),
        item_quantity: it.quantity,
      })),
    },
    return_info: {
      return_state: senderAddress.state,
      return_city: senderAddress.city,
      return_district: senderAddress.district,
      return_name: sender.name,
      return_phone: normalizeVnPhone(sender.phone),
      return_detail_address: senderOriginal,
      return_address_version: senderAddress.addressVersion,
    },
  };
  return payload;
}

export async function spxCreateOrder(
  input: SpxCreateInput,
  pickupTime?: number,
  senderOverride?: SpxSenderInfo
) {
  const config = await requireConfig();
  const payload = buildSpxOrderPayload(
    input,
    senderOverride ? { ...config, sender: senderOverride } : config,
    pickupTime
  );
  const data = await spxPost("/open/api/v1/order/batch_create_order", { orders: [payload] });
  const created =
    (Array.isArray(data.orders) ? data.orders : []).find(
      (row: any) => row?.tracking_no && (!row?.order_id || String(row.order_id) === payload.order_id)
    ) || null;
  if (!created) {
    const failList = Array.isArray(data.fail_list) ? data.fail_list : [];
    const fail =
      failList.find((row: any) => !row?.order_id || String(row.order_id) === payload.order_id) ||
      (failList.length === 1 ? failList[0] : undefined);
    if (fail) {
      throw new SpxApiError(fail.ret_code || 4000, fail.message || "Tạo đơn SPX thất bại", fail.debug_msg);
    }
  }
  if (!created || !created.tracking_no) {
    throw uncertainSpxError(
      "SPX không trả về mã vận đơn và cũng không báo lỗi rõ ràng nên chưa rõ vận đơn đã được tạo hay chưa. Kiểm tra lại trên SPX trước khi tạo lại."
    );
  }
  return created;
}

// ---------- Hủy đơn ----------

export async function spxCancelOrder(trackingNo: string, reason = 2) {
  const data = await spxPost("/open/api/v1/order/cancel_order", {
    orders: [{ tracking_no: trackingNo, cancel_reason: reason }],
  });
  return assertSpxShipmentConfirmed(data, trackingNo, "hủy đơn");
}

// ---------- Tra cứu hành trình ----------

export async function spxTrackOrders(trackingNos: string[]) {
  const data = await spxPost("/open/api/v1/order/get_order_tracking_info", { tracking_no: trackingNos });
  return (data.orders || []) as any[];
}

// ---------- Tính phí trước khi tạo đơn (2.1, đường dẫn đúng như trang hiển thị) ----------
// LƯU Ý: trên trang tài liệu, 2.1 Check Shipping Fee hiển thị get_order_fee còn
// 2.2 Get Order Fee hiển thị get_shipping_fee — có vẻ bị hoán đổi tên. Hàm này dùng
// đúng đường dẫn của 2.1; nếu SPX báo lỗi thì đổi sang get_shipping_fee và báo lại.
// parcel_category: tài liệu không công bố ngưỡng kg cho 1-nhỏ/2-vừa/3-lớn nên
// route sẽ tự chọn theo cân nặng (dưới 2kg: 1, dưới 10kg: 2, còn lại: 3).
export async function spxCheckFee(input: {
  pickupState: string;
  pickupCity: string;
  pickupDistrict: string;
  deliverState: string;
  deliverCity: string;
  deliverDistrict: string;
  weightKg: number;
  isCod: boolean;
  parcelCategory: number;
}) {
  const pickupAddress = validateSpxOfficialRouteAddress(
    {
      state: input.pickupState,
      city: input.pickupCity,
      district: input.pickupDistrict,
    },
    "lấy hàng"
  );
  const deliverAddress = validateSpxOfficialRouteAddress(
    {
      state: input.deliverState,
      city: input.deliverCity,
      district: input.deliverDistrict,
    },
    "nhận hàng"
  );
  const data = await spxPost("/open/api/v1/order/get_order_fee", {
    pickup_info: {
      pickup_mode: 0,
      pickup_state: pickupAddress.state,
      pickup_city: pickupAddress.city,
      pickup_district: pickupAddress.district,
    },
    deliver_info: {
      deliver_mode: 0,
      deliver_state: deliverAddress.state,
      deliver_city: deliverAddress.city,
      deliver_district: deliverAddress.district,
    },
    parcel_info: {
      is_cod: input.isCod ? 1 : 0,
      is_return: 0,
      delivery_type: 1,
      logistics_service_type: 1,
      parcel_category: input.parcelCategory,
      parcel_weight: input.weightKg,
    },
    service_type: 1,
  });
  return data;
}

// ---------- Phí của đơn đã tạo (2.2, đường dẫn đúng như trang hiển thị) ----------

export async function spxGetOrderFee(input: { orderId?: string; trackingNo?: string }) {
  if (!input.orderId && !input.trackingNo) {
    throw new Error("Cần order_id hoặc tracking_no để lấy phí đơn SPX.");
  }
  const data = await spxPost("/open/api/v1/order/get_shipping_fee", {
    ...(input.orderId ? { order_id: input.orderId } : {}),
    ...(input.trackingNo ? { tracking_no: input.trackingNo } : {}),
  });
  return data;
}

// ---------- Lấy vận đơn để in ----------

export async function spxGetWaybill(trackingNo: string) {
  const data = await spxPost("/open/api/v1/order/get_waybill", {
    orders: [
      {
        tracking_no: trackingNo,
        paper_type: 1, // vận đơn nhiệt
        paper_size: 1, // 10*15cm
        paper_orientation: 2, // dọc
        label_info: { label_format: 2 }, // vận đơn nhiệt
      },
    ],
  });
  const fail = Array.isArray(data.fail_list) && data.fail_list[0];
  if (fail) {
    throw new SpxApiError(fail.ret_code || 3000, fail.message || "Lấy vận đơn SPX thất bại", fail.debug_msg);
  }
  const waybill =
    (Array.isArray(data.orders) ? data.orders : []).find(
      (row: any) => String(row?.tracking_no || "") === trackingNo
    ) || null;
  if (!waybill) {
    throw new SpxApiError(
      3000,
      `SPX không trả về vận đơn khớp mã ${trackingNo}.`
    );
  }
  return waybill;
}

// ---------- Sửa đơn (1.9, bản cũ) ----------
// LƯU Ý: endpoint 1.9 chỉ sửa khi đơn đang chờ lấy hàng và chỉ nhận các trường
// pickup/deliver/parcel dạng ID, KHÔNG có cod_amount. Muốn sửa số tiền COD phải
// dùng Update Order V2 (1.11) — sẽ đọc thêm tài liệu đó trước khi làm nút sửa COD.
export async function spxUpdateOrder(
  trackingNo: string,
  patch: { isCod?: number; deliveryType?: number; logisticsServiceType?: number; parcelCategory?: number }
) {
  const data = await spxPost("/open/api/v1/order/update_order", {
    orders: [
      {
        tracking_no: trackingNo,
        parcel_info: {
          ...(patch.isCod !== undefined ? { is_cod: patch.isCod } : {}),
          ...(patch.deliveryType !== undefined ? { delivery_type: patch.deliveryType } : {}),
          ...(patch.logisticsServiceType !== undefined
            ? { logistics_service_type: patch.logisticsServiceType }
            : {}),
          ...(patch.parcelCategory !== undefined ? { parcel_category: patch.parcelCategory } : {}),
        },
      },
    ],
  });
  return assertSpxShipmentConfirmed(data, trackingNo, "sửa đơn");
}

// ---------- Sửa đơn (1.11 Update Order V2 — thay thế 1.9 đã Deprecated) ----------
// Endpoint: /open/api/v2/order/update_order, MỘT đơn mỗi request.
// GOTCHA QUAN TRỌNG theo tài liệu: phải truyền ĐỦ mọi trường, trường nào không
// truyền sẽ bị ghi đè thành giá trị 0. Vì vậy hàm này nhận TOÀN BỘ thông tin đơn
// (xây từ đơn FB CRM + cấu hình, giống lúc tạo) rồi áp các thay đổi lên trên.
// Sau khi sửa, vận đơn (AWB) cần in lại.
// COD sửa được trước khi giao hoặc khi trạng thái là delivery on hold, tối đa 20.000.000đ (VN).
// Cấu trúc body: các trường sender/deliver/parcel/fulfillment nằm PHẲNG trong order
// (chỉ base_info lồng riêng), theo cách bảng tài liệu liệt kê. Nếu SPX báo lỗi tham
// số thì thử dạng lồng sender_info/deliver_info/parcel_info/fulfillment_info như bản tạo đơn.
// high_value_processing_collection: tài liệu V2 ghi VN bắt buộc là 1, nhưng để nhất
// quán với lúc tạo đơn (đang để 0, chưa có giá trị bảo hiểm gốc) thì hàm này giữ
// nguyên giá trị lúc tạo; nếu SPX báo lỗi bắt buộc thì đổi cả tạo đơn lẫn sửa sang 1
// kèm express_insured_value = tổng tiền hàng.
export interface SpxUpdateV2Input {
  trackingNo: string;
  orderId: string;
  sender: {
    name: string;
    phone: string;
    state: string;
    city: string;
    district: string;
    detailAddress: string;
  };
  deliver: {
    name: string;
    phone: string;
    state: string;
    city: string;
    district: string;
    detailAddress: string;
    instruction?: string;
  };
  parcelWeightKg: number;
  parcelItemName: string;
  parcelItemQuantity: number;
  itemList?: SpxCreateItem[];
  paymentRole: number; // 1 shop trả, 2 khách trả
  codCollection: number;
  codAmount: number;
  pickupTime: number;
  // Vận đơn ĐÃ tạo: không mặc định bật; route truyền lựa chọn đã ghi
  // hoặc lựa chọn anh đổi rõ ràng.
  allowPartialDelivery?: boolean;
  // Đồng kiểm của vận đơn ĐÃ tạo: route truyền lựa chọn đã ghi trên đơn
  // (đơn cũ chưa ghi thì giữ 0 như lúc tạo, không tự bật khi sửa COD).
  allowMutualCheck?: boolean;
}

export function buildSpxUpdateV2Payload(input: SpxUpdateV2Input) {
  if (input.itemList) validateSpxItems(input.itemList);
  const senderAddress = validateSpxOfficialRouteAddress(input.sender, "lấy hàng");
  const deliverAddress = validateSpxOfficialRouteAddress(input.deliver, "nhận hàng");
  const senderOriginal = joinOfficialDetail([
    input.sender.detailAddress,
    input.sender.district,
    input.sender.city,
    input.sender.state,
  ]);
  const order: any = {
    tracking_no: input.trackingNo,
    order_id: input.orderId.slice(0, 32),
    base_info: { service_type: 1 },
    sender_state: senderAddress.state,
    sender_city: senderAddress.city,
    sender_district: senderAddress.district,
    sender_name: input.sender.name,
    sender_phone: normalizeVnPhone(input.sender.phone),
    sender_detail_address: senderOriginal,
    deliver_state: deliverAddress.state,
    deliver_city: deliverAddress.city,
    deliver_district: deliverAddress.district,
    deliver_name: input.deliver.name,
    deliver_phone: normalizeVnPhone(input.deliver.phone),
    deliver_detail_address: input.deliver.detailAddress,
    ...(input.deliver.instruction
      ? { deliver_instruction: input.deliver.instruction.slice(0, 256) }
      : {}),
    parcel_weight: input.parcelWeightKg,
    parcel_item_name: input.parcelItemName.slice(0, 64),
    parcel_item_quantity: input.parcelItemQuantity,
    ...(input.itemList && input.itemList.length > 0
      ? {
          item_list: input.itemList.map((it) => ({
            item_name: it.name,
            ...(it.sku ? { item_code: it.sku } : {}),
            item_weight: String(it.weightGrams),
            item_price: String(Math.round(it.price)),
            item_quantity: it.quantity,
          })),
        }
      : {}),
    payment_role: input.paymentRole,
    cod_collection: Number(input.codAmount || 0) > 0 ? 1 : 0,
    cod_amount: Number(input.codAmount || 0) > 0 ? Math.round(input.codAmount) : 0,
    high_value_processing_collection: 0,
    collect_type: 1,
    pickup_time: input.pickupTime,
    allow_mutual_check: input.allowMutualCheck === true ? 1 : 0,
    allow_try_on: 0,
    allow_partial_delivery: input.allowPartialDelivery === true ? 1 : 0,
    rider_call_before_partial_delivery: 1,
  };
  return order;
}

export async function spxUpdateOrderV2(input: SpxUpdateV2Input) {
  const order = buildSpxUpdateV2Payload(input);
  const data = await spxPost("/open/api/v2/order/update_order", { order });
  // ret_code = 0 vẫn có thể kèm nhóm cập nhật thất bại trong update_order_result_list.
  const failed = (data.update_order_result_list || []).filter((r: any) => r.result_code !== 0);
  if (failed.length > 0) {
    const names = failed
      .map((r: any) => `${r.update_info_type}: ${r.result_msg || r.result_code}`)
      .join("; ");
    throw new SpxApiError(0, `SPX cập nhật một phần thất bại: ${names}`);
  }
  // Success requires a confirmation record for this shipment; an
  // empty/foreign response is an uncertain outcome, not a success.
  assertSpxShipmentConfirmed(data, input.trackingNo, "sửa đơn");
  return data;
}
