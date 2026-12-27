// Client SPX qua COOKIE PHIÊN ĐĂNG NHẬP trên portal web (spx.vn / account.spx.vn)
// — ĐƯỜNG TẠM THỜI trong lúc chờ API chính thức (app-id/app-secret).
// CHỈ chạy phía server. Cookie là phiên đăng nhập của shop, KHÔNG BAO GIỜ
// được trả về client, không commit lên Git, không gửi qua chat.
// Cookie lấy ở đâu: đăng nhập portal SPX trên trình duyệt → DevTools →
// Network → copy header Cookie → dán vào .env.local (SPX_COOKIE=...).
// Xem hướng dẫn: ~/workspace/fbcrm_probe/spx-cookie-guide.md
//
// ✅ ENDPOINT ĐÃ XÁC MINH (03/12/2026) — tìm trong file JS bundle của portal
// (remoteEntry.js + __federation_expose_apis + pages-order-creation...,
// tải bằng cookie thật) và KIỂM CHỨNG LIVE bằng cookie thật:
//   - GET  /shipment/order/logistic/order/get_order_info?spx_tn=...&language_code=vi
//          → HTTP 200 {retcode:0, data:{...}} với mã thật của shop (14 mốc
//          hành trình trong sls_tracking_info.records); mã SPX-VNDH84912052
//          (đơn 0001 trong app) trả retcode 1000 "data not found in db" và
//          list_all_order total:0 → mã đó KHÔNG phải đơn thật của shop này.
//   - POST /shipment/order/logistic/order/list_all_order
//          → HTTP 200 {retcode:0, data:{total:95, list:[...]}} (khớp đúng
//          95 đơn trên portal). Dùng để kiểm tra phiên.
//   - POST /shipment/order/logistic/order/batch_check_order (KIỂM TRA +
//          ƯỚC TÍNH PHÍ — portal gọi khi bấm "Tạo đơn", TRƯỚC khi tạo).
//          Body {list:[order]} (cùng cấu trúc payload tạo đơn). Trả
//          data.list[0] = khối phí (esf_info, estimated_shipping_fee,
//          basic_shipping_fee, vat_fee, ...) — PHẢI gộp vào payload tạo
//          đơn, thiếu khối này thì create trả 2002 "parse param failed"
//          (xác minh 03/12/2026 bằng cách trừ dần khối phí). Header
//          X-Nonce-Token (lấy từ get_nonce_token) như create.
//          GỬI KÈM voucher_code + account_voucher_id:"0" trong từng order
//          thì check trả phí SAU giảm (estimated 11000 thay vì 15000).
//   - POST /shipment/promotion/logistic/voucher/list_voucher
//          → LIỆT KÊ MÃ GIẢM của shop cho 1 đơn (portal gọi khi mở form
//          tạo đơn). Body {order_info:{product_id, weight (kg),
//          express_insured_value, pickup_info:{state,city,detail_address,
//          address_version:2}, pickup_postcode:"", deliver_info:{state,
//          city,detail_address,address_version:2}, deliver_phone (9 số
//          KHÔNG mã nước 84), payment_role:1, delivery_postcode:"",
//          collect_type:1, allow_mutual_check:0, allow_try_on:0,
//          allow_partial_delivery:0, allow_exchange:0,
//          rider_call_before_partial_delivery:1, vas_info:{},
//          insurance_collect:1}}. Trả data.{voucher_list,
//          available_voucher_list:[{voucher_code, account_voucher_id:"0",
//          shipping_fee_voucher:"4000", voucher_name, min_spend:"15000",
//          discount_amount:"4000", start_time, end_time, ...}]}.
//          MÃ XOAY THEO THÁNG (11/2026 VOCMKT257_Nov_TrialPrice_4000ST,
//          12/2026 VOCMKT297_Dec_TrialPrice1_4000ST) — KHÔNG hardcode mã,
//          luôn hỏi list_voucher trước mỗi lần tạo/check. Mã trial giảm
//          4000đ, yêu cầu phí gốc >= min_spend 15000 (tuyến ngắn/phí gốc
//          dưới 15000 thì available_voucher_list rỗng → tạo không mã).
//          KIỂM CHỨNG LIVE 03/12/2026: list_voucher trả đúng mã tháng 12
//          ("Giảm 4.000Đ đơn từ 15.000Đ"); check CÓ mã → estimated 11000
//          (voucher 4000), check KHÔNG mã → 15000. Endpoint
//          batch_check_voucher KHÔNG phải chỗ liệt kê (chỉ trả
//          draft_id_list) — đừng dùng nhầm.
//   - POST /shipment/promotion/logistic/voucher/check_voucher
//          → kiểm tra 1 mã có áp được cho đơn không. Body {voucher_code,
//          account_voucher_id:"0", order_info:<như list_voucher>}.
//          Trả data.{voucher_instance_id}. BẮT BUỘC trước khi tạo: create
//          PHẢI gửi kèm voucher_instance_id này thì SPX mới trừ mã, thiếu
//          là create trả 500 "voucher info invalid" (gặp 03/12/2026 khi
//          tạo đơn test 0004 chỉ gửi voucher_code). Mã instance id này
//          khác mỗi lần gọi check_voucher nên phải gọi mới cho từng đơn,
//          không cache/dùng lại mã của đơn khác.
//   - GET  /shipment/merchant/open/location/v2/detail_address_fuzzy_search
//          ?input=...&country=VN&language=vi&address_version=2
//          → phân giải địa chỉ text thô thành tỉnh/phường + SĐT + địa chỉ
//          chi tiết (địa giới MỚI 2 cấp). Dùng khi dán địa chỉ vào form.
//   - GET  /shipment/merchant/open/location/getLocationId
//          ?location_name=Tỉnh,Phường&country=VN&address_version=2
//          → đổi tên tỉnh/phường thành location_id.
//   - POST /shipment/account/api/address/create (type 1 = người gửi,
//          type 2 = người nhận) → lưu địa chỉ vào sổ, lấy address_id.
//          Trùng thì trả 30010 (đã tồn tại) — khi đó tìm lại bằng
//          condition_search.
//   - POST /shipment/account/api/address/condition_search
//          body {type, query_type:2} → danh sách địa chỉ đã lưu trong sổ.
//   - POST /shipment/order/logistic/order/batch_create_order (v1 —
//          endpoint trang tao don 1 don cua portal dung, ĐÃ KIỂM CHỨNG
//          LIVE 03/12/2026: body thật bắt bằng CDP, retcode 0, đơn test
//          VN265032273570896M / SPXVN06380046353C tạo thành công rồi hủy
//          ngay. Header X-Nonce-Token (lấy từ
//          GET /shipment/order/common/get_nonce_token → data.nonce_token),
//          Content-Type application/json;charset=UTF-8.
//          LƯU Ý: v2 (POST .../v2/batch_create_order) KHÔNG phải endpoint
//          trang tạo đơn 1 đơn dùng — v2 trả 2001 "param is invalid" với
//          mọi payload đã thử 03/12/2026 (kể cả payload gần như sao y đơn
//          thật). ĐÃ ĐỔI VỀ v1 03/12/2026 sau khi bắt được body thật.
//          Tạo đơn BẮT BUỘC có address_id + location_id (phân giải địa
//          chỉ) VÀ khối phí (từ batch_check_order) — thiếu 1 trong 2 thì
//          trả 2002 "parse param failed" (xác minh 03/12/2026).
//   - POST /shipment/order/logistic/order/batch_cancel_order
//          body {list:[order_sn]} (mảng chuỗi order_sn, KHÔNG phải tracking_no).
//          Trả data = {fail_list:[{order_sn}], list:[...]}.
// Envelope trả chung: {retcode, message, detail, debug, data}.
// retcode 0 = thành công; 1000 = không tìm thấy; 10010 = hết phiên (Unauthorized).
//
// TẦN SUẤT GỌI: chỉ gọi khi người dùng bấm tạo đơn / tra hành trình / hủy đơn
// / kiểm tra phiên. TUYỆT ĐỐI KHÔNG poll tự động — gọi dồn dập có thể bị SPX
// chặn hoặc khóa tạm.

import { SPX_ORDER_STATUS_TEXT } from "./spxClient";
import { extractSpxMutualCheckFee } from "./spxMutualCheck";
import {
  effectiveSpxPartialDelivery,
  extractSpxPartialDeliveryFee,
} from "./spxPartialDelivery";
import type { SpxCreateInput } from "./spxClient";
import type { SpxSenderInfo } from "./spxConfig";
import {
  AmbiguousLegacyAddressError,
  assertSpxResolvedAddressMatches,
  bareAddressName,
  convertLegacyAddress,
  expectedNewProvincesForLegacyProvince,
  legacyDistrictRouteCandidates,
  legacyProvinceWardCandidates,
  matchSplitLegacyAddressCandidate,
  sameAddressUnitName,
  splitLegacyAddressCandidates,
  splitLegacyAddressDetailRoute,
  tokenContainsAddressPhrase,
  type ConvertedAddress,
} from "./vietnamAddressConversion";
import { normalizeVietnamese } from "./vietnamAddressGazetteer";
import {
  findNewWard,
  newProvinceCodeFromDisplay,
} from "./vietnamAddressGazetteerNew";

export class SpxCookieSessionExpiredError extends Error {
  code = "SPX_COOKIE_EXPIRED";
  constructor(message?: string) {
    super(
      message ||
        "Phiên SPX hết hạn — đăng nhập lại portal SPX và cập nhật cookie trong .env.local (SPX_COOKIE)."
    );
    this.name = "SpxCookieSessionExpiredError";
  }
}

export class SpxCookieNotFoundError extends Error {
  code = "SPX_NOT_FOUND";
  retcode = 1000;
  constructor(message?: string) {
    super(message || "SPX không tìm thấy vận đơn này trong tài khoản shop đang kết nối.");
    this.name = "SpxCookieNotFoundError";
  }
}

export class SpxCookieNotConfiguredError extends Error {
  code = "SPX_COOKIE_NOT_CONFIGURED";
  constructor(message?: string) {
    super(
      message ||
        "Chưa cấu hình đường cookie SPX (thiếu SPX_COOKIE trong .env.local) — xem hướng dẫn lấy cookie."
    );
    this.name = "SpxCookieNotConfiguredError";
  }
}

export class SpxWebCheckError extends Error {
  retcode: number;
  uncertain = false;
  constructor(retcode: number, message: string) {
    super(message);
    this.name = "SpxWebCheckError";
    this.retcode = retcode;
  }
}

// SPX answered with an explicit retcode: a definite rejection, safe to
// treat as "not done". The retcode is preserved for classification
// (e.g. 120023 COD-address fallback, 30010 address already exists).
export class SpxWebError extends Error {
  retcode: number;
  uncertain = false;
  constructor(retcode: number, message: string) {
    super(message);
    this.name = "SpxWebError";
    this.retcode = retcode;
  }
}

// The mutating request was sent but no definite answer came back
// (timeout / network failure / 5xx or non-JSON without a retcode /
// success response missing its confirmation record). SPX may already
// have created/cancelled/updated the shipment: callers must reconcile
// before retrying instead of assuming failure.
export class SpxUncertainOutcomeError extends Error {
  code = "SPX_OUTCOME_UNKNOWN";
  uncertain = true;
  constructor(message?: string) {
    super(
      message ||
        "Chưa rõ SPX đã xử lý yêu cầu hay chưa. Kiểm tra lại trên SPX trước khi thử lại để tránh trùng vận đơn."
    );
    this.name = "SpxUncertainOutcomeError";
  }
}

export function isSpxUncertainOutcome(error: unknown): boolean {
  return Boolean((error as { uncertain?: boolean } | null)?.uncertain);
}

function scrubSpxSecret(text: string, cookie: string): string {
  let out = String(text || "");
  if (cookie && cookie.length >= 8) out = out.split(cookie).join("[redacted]");
  return out.replace(/Cookie:\s*[^\s]+/gi, "Cookie: [redacted]");
}

const SPX_WEB_BASE = "https://spx.vn";
const SPX_WEB_REFERER = "https://spx.vn/spx-admin";

// Endpoint đã xác minh trên portal thật (03/12/2026). Vẫn cho ghi đè qua
// .env.local (SPX_WEB_<KIND>_PATH) nếu SPX đổi đường — nhưng mặc định đã đúng,
// không cần cấu hình thêm mới chạy được.
const SPX_WEB_DEFAULT_PATHS: Record<string, string> = {
  // Tao don dung v1 — v1 moi la endpoint trang tao don 1 don cua portal
  // dung (pages-order-creation-v2 goi batchCreateOrderV2 NHUNG POST toi
  // .../batch_create_order — bat duoc bang CDP 03/12/2026, retcode 0).
  // v2 tra 2001 "param is invalid" voi moi payload da thu (03/12/2026).
  create: "/shipment/order/logistic/order/batch_create_order",
  // Kiem tra + uoc tinh phi TRUOC KHI tao (portal goi khi bam "Tao don").
  // Tra ve khoi phi (esf_info, estimated_shipping_fee, ...) — BAT BUOC
  // phai gop vao payload tao don, thieu khoi nay thi create tra 2002
  // "parse param failed" (xac minh 03/12/2026 bang cach tru dan khoi phi).
  check: "/shipment/order/logistic/order/batch_check_order",
  // Liệt kê mã giảm của shop cho 1 đơn — xem ghi chú endpoint ở đầu file.
  // KHÔNG cần header X-Nonce-Token (kiểm chứng live 03/12/2026).
  voucherList: "/shipment/promotion/logistic/voucher/list_voucher",
  // Kiểm tra 1 mã + lấy voucher_instance_id (bắt buộc để tạo đơn có mã).
  voucherCheck: "/shipment/promotion/logistic/voucher/check_voucher",
  track: "/shipment/order/logistic/order/get_order_info",
  cancel: "/shipment/order/logistic/order/batch_cancel_order",
  // Sửa vận đơn đã tạo trên portal (15/12/2026 đã dùng để bật đồng kiểm
  // hàng loạt: SPX trả danh sách trường thay đổi + can_update=false cho
  // đơn không sửa được). Giao một phần chỉ sửa được trước khi bưu tá
  // lấy hàng theo điều khoản SPX.
  update: "/shipment/order/logistic/order/update_order",
  list: "/shipment/order/logistic/order/list_all_order",
  nonce: "/shipment/order/common/get_nonce_token",
  // Phan giai dia chi (portal dung khi dan dia chi vao form tao don):
  // fuzzy_search tach dia chi thanh tinh/phuong + SĐT; getLocationId doi
  // ten tinh/phuong thanh location_id; address/create luu vao so dia chi
  // de lay address_id; condition_search tim address_id da luu.
  fuzzySearch: "/shipment/merchant/open/location/v2/detail_address_fuzzy_search",
  locationId: "/shipment/merchant/open/location/getLocationId",
  addressCreate: "/shipment/account/api/address/create",
  addressSearch: "/shipment/account/api/address/condition_search",
};

// Mã sản phẩm của gói Standard Service trên portal (đơn thật trả về
// base_info.product_id = 53001, order_type = 1, create_method = 1;
// order_source KHONG gui trong request — server tu gan).
const SPX_WEB_PRODUCT_ID = 53001;

// Cookie lấy từ .env.local trên máy chạy app (server-only). Không đọc từ DB,
// không nhận từ client — cookie hết hạn thường xuyên, nhập tay qua file env
// là cách an toàn nhất, tránh lộ phiên đăng nhập qua giao diện web.
export function getSpxCookieConfig(): { cookie: string } | null {
  const cookie = (process.env.SPX_COOKIE || "").trim();
  if (!cookie) return null;
  return { cookie };
}

export function isSpxCookieConfigured(): boolean {
  return !!getSpxCookieConfig();
}

function getSpxWebEndpoint(kind: "create" | "check" | "track" | "cancel" | "update" | "list" | "nonce" | "fuzzySearch" | "locationId" | "addressCreate" | "addressSearch" | "voucherList" | "voucherCheck"): string {
  const key = `SPX_WEB_${kind.toUpperCase()}_PATH`;
  const path = (process.env[key] || "").trim() || SPX_WEB_DEFAULT_PATHS[kind];
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${SPX_WEB_BASE}${p}`;
}

// Một số portal dùng token CSRF: cookie XSRF-TOKEN (hoặc csrf_token) + header
// X-XSRF-TOKEN. Hàm này bóc token từ chuỗi cookie nếu có; không có thì thôi
// (portal SPX không thấy bắt buộc — giữ để phòng thủ).
function extractCsrfToken(cookie: string): string | undefined {
  const m = cookie.match(/(?:XSRF-TOKEN|csrf_token|xsrf_token|spx_csrf)=([^;]+)/i);
  if (!m) return undefined;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

function isLoginPage(text: string): boolean {
  const t = (text || "").toLowerCase();
  return (
    t.includes("đăng nhập với sms") ||
    t.includes("authenticate/login") ||
    t.includes("account.spx.vn") ||
    (t.includes("<html") && t.includes("đăng nhập"))
  );
}

// Non-mutating SPX reads (fuzzy/location/address search/voucher/check/
// list/nonce) are idempotent: one retry on a network/timeout/5xx blip
// instead of failing the whole push. Mutating calls never auto-retry.
async function spxWebFetch(
  url: string,
  opts: {
    method?: string;
    body?: any;
    cookie: string;
    nonce?: string;
    mutating?: boolean;
    timeoutMs?: number;
  }
): Promise<any> {
  try {
    return await spxWebFetchOnce(url, opts);
  } catch (e: any) {
    const retryable =
      !opts.mutating &&
      !(e instanceof SpxCookieSessionExpiredError) &&
      !(e instanceof SpxCookieNotFoundError) &&
      !(e instanceof SpxWebError) &&
      /không gọi được portal spx|không đọc được phản hồi spx|không phải json \(http 5/i.test(
        String(e?.message || "")
      );
    if (!retryable) throw e;
    await new Promise((r) => setTimeout(r, 800));
    return spxWebFetchOnce(url, opts);
  }
}

async function spxWebFetchOnce(
  url: string,
  opts: {
    method?: string;
    body?: any;
    cookie: string;
    nonce?: string;
    // True for requests that change SPX state (create/cancel/save
    // address): a timeout/network failure after sending is an
    // uncertain outcome, not a definite failure.
    mutating?: boolean;
    timeoutMs?: number;
  }
): Promise<any> {
  const csrf = extractCsrfToken(opts.cookie);
  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method || "POST",
      headers: {
        "Content-Type": "application/json;charset=UTF-8",
        Accept: "application/json, text/plain, */*",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Referer: SPX_WEB_REFERER,
        Origin: SPX_WEB_BASE,
        "X-Requested-With": "XMLHttpRequest",
        ...(csrf ? { "X-XSRF-TOKEN": csrf } : {}),
        ...(opts.nonce ? { "X-Nonce-Token": opts.nonce } : {}),
        Cookie: opts.cookie,
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      redirect: "manual",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 20000),
    });
  } catch (e: any) {
    const timedOut = e?.name === "TimeoutError" || e?.name === "AbortError";
    if (opts.mutating) {
      throw new SpxUncertainOutcomeError(
        `Chưa rõ SPX đã xử lý yêu cầu hay chưa (${timedOut ? "hết thời gian chờ" : "lỗi mạng"} sau khi đã gửi). Kiểm tra lại trên SPX trước khi thử lại để tránh trùng vận đơn.`
      );
    }
    throw new Error(
      scrubSpxSecret(
        `Không gọi được portal SPX: ${timedOut ? "hết thời gian chờ" : e.message || e}`,
        opts.cookie
      )
    );
  }

  // Portal hết phiên thường trả redirect về trang đăng nhập (302) hoặc trả
  // thẳng trang HTML đăng nhập (200). Cả hai đều nghĩa là cookie đã hết hạn.
  const loc = res.headers.get("location") || "";
  if ((res.status === 301 || res.status === 302 || res.status === 303 || res.status === 307) && /login|authenticate/i.test(loc)) {
    throw new SpxCookieSessionExpiredError();
  }
  let text: string;
  try {
    text = await res.text();
  } catch (e: any) {
    if (opts.mutating) throw new SpxUncertainOutcomeError();
    throw new Error(scrubSpxSecret(`Không đọc được phản hồi SPX: ${e.message || e}`, opts.cookie));
  }
  if (isLoginPage(text)) {
    throw new SpxCookieSessionExpiredError();
  }
  if (res.status === 401 || res.status === 403) {
    throw new SpxCookieSessionExpiredError(
      `Portal SPX từ chối phiên (HTTP ${res.status}) — có thể cookie đã hết hạn hoặc thiếu token CSRF. Đăng nhập lại và cập nhật cookie.`
    );
  }
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    if (opts.mutating) {
      throw new SpxUncertainOutcomeError(
        `Chưa rõ SPX đã xử lý yêu cầu hay chưa (portal trả HTTP ${res.status} không phải JSON). Kiểm tra lại trên SPX trước khi thử lại.`
      );
    }
    throw new Error(`Portal SPX trả về không phải JSON (HTTP ${res.status}).`);
  }
  // Envelope thật của portal: {retcode, message, detail, debug, data}.
  // retcode 0 = thành công; 10010 = hết phiên; 1000 = không tìm thấy.
  const code = json.retcode ?? json.ret_code ?? json.code ?? json.status;
  if (code === 10010) {
    throw new SpxCookieSessionExpiredError(
      "Portal SPX báo hết phiên (retcode 10010) — đăng nhập lại và cập nhật cookie."
    );
  }
  if (typeof code === "number" && code !== 0) {
    const msg = scrubSpxSecret(
      json.message || json.msg || `Portal SPX báo lỗi (retcode ${code}).`,
      opts.cookie
    );
    if (code === 1000) throw new SpxCookieNotFoundError();
    throw new SpxWebError(code, msg);
  }
  if (json.success === false) {
    throw new Error(
      scrubSpxSecret(json.message || json.msg || "Portal SPX báo thất bại.", opts.cookie)
    );
  }
  if (opts.mutating && res.status >= 500) {
    throw new SpxUncertainOutcomeError(
      `Chưa rõ SPX đã xử lý yêu cầu hay chưa (portal trả HTTP ${res.status}). Kiểm tra lại trên SPX trước khi thử lại.`
    );
  }
  return json.data ?? json;
}

// Lấy nonce token để tạo đơn (portal bắt header X-Nonce-Token khi tạo đơn).
// GET /shipment/order/common/get_nonce_token → data.nonce_token.
async function getNonceToken(cookie: string): Promise<string> {
  const data = await spxWebFetch(getSpxWebEndpoint("nonce"), { method: "GET", cookie });
  const token = data?.nonce_token || data?.nonceToken;
  if (!token) throw new Error("Portal SPX không trả về nonce token để tạo đơn.");
  return token;
}

// ---------- Chuẩn hóa SĐT cho PORTAL (khác API chính thức) ----------
// Đơn thật trả về từ get_order_info lưu SĐT dạng 11 số có mã nước 84:
//   sender_phone "84702287597", deliver_phone "84915143831".
// API chính thức dùng dạng 9 số bỏ 0 đầu (normalizeVnPhone trong
// spxClient.ts) — nhưng portal KHÔNG chấp nhận dạng đó, gửi 9 số thì
// SPX trả "parse param failed" (03/12/2026, đơn 0001). Portal cần 84.
// (03/12/2026) — sửa sau khi đối chiếu đơn thật SPXVN06394765410C.
export function normalizePortalPhone(phone: string): string {
  const d = (phone || "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("84")) return d;
  if (d.length === 10 && d.startsWith("0")) return "84" + d.slice(1);
  if (d.length === 9) return "84" + d;
  return d;
}

// ---------- Phân giải địa chỉ theo portal (BẮT BUỘC trước khi tạo đơn) ----------
// Portal KHÔNG gửi địa chỉ dạng text thô: nó phân giải địa chỉ qua
// fuzzy_search (tách tỉnh/phường + SĐT), đổi tên tỉnh/phường thành
// location_id qua getLocationId, rồi lưu vào sổ địa chỉ để lấy address_id.
// Cả batch_check_order và batch_create_order đều BẮT BUỘC có address_id +
// location_id — thiếu thì trả 2002 "parse param failed" (xác minh
// 03/12/2026: chỉ location_id không đủ; chỉ item_id cũng không đủ).
// Địa chỉ anh điền theo địa giới cũ phải giữ nguyên ở các trường hiển thị
// state/city/district/detail_address (address_version=0). Địa giới mới chỉ
// dùng nội bộ để lấy location_id/address_id đúng tuyến và đối chiếu fuzzy;
// không ghi đè địa chỉ cũ thành tỉnh/xã mới trong payload tạo đơn.
export interface SpxDisplayAddress {
  state: string; // tỉnh/thành đúng như anh điền
  city: string; // quận/huyện cũ, hoặc phường/xã nếu địa chỉ mới 2 cấp
  district?: string; // phường/xã cũ; trống với địa chỉ mới 2 cấp
  detailAddress: string; // toàn bộ địa chỉ gốc, giữ nguyên địa giới cũ
  addressVersion: 0 | 2;
}

export interface SpxResolvedAddress {
  addressId: string;
  addressPkId?: number;
  // Địa giới mới tương đương, chỉ để định tuyến/đối chiếu nội bộ.
  state: string;
  stateLocationId: number;
  city: string;
  cityLocationId: number;
  detailAddress: string;
  displayAddress?: SpxDisplayAddress;
  phone: string; // dạng 84 + 9 số
  addressUncertainTag: number;
}

function last9Digits(phone: string): string {
  const d = (phone || "").replace(/\D/g, "");
  return d.length >= 9 ? d.slice(-9) : d;
}

// Đổi tên tỉnh/phường thành location_id (GET, không cần nonce).
async function spxWebGetLocationIds(cookie: string, provinceName: string, cityName: string): Promise<{ stateLocationId: number; cityLocationId: number }> {
  const q = new URLSearchParams({
    location_name: `${provinceName},${cityName}`,
    country: "VN",
    address_version: "2",
  });
  const data = await spxWebFetch(`${getSpxWebEndpoint("locationId")}?${q.toString()}`, { method: "GET", cookie });
  const list = Array.isArray(data) ? data : data?.list || [];
  // Choose by exact name + unit type + parent + version among ALL
  // candidates. Taking the first level-0/level-1 row can pick a
  // same-named ward in another province or block a valid route.
  const versionOk = (it: any) =>
    it?.address_version === undefined || Number(it.address_version) === 2;
  const stateCandidates = list.filter(
    (it: any) =>
      Number(it?.level) === 0 &&
      Number(it?.location_id) > 0 &&
      versionOk(it) &&
      sameAddressUnitName(String(it?.name || ""), provinceName)
  );
  const pairs: Array<{ stateLocationId: number; cityLocationId: number }> = [];
  for (const stateItem of stateCandidates) {
    const stateLocationId = Number(stateItem.location_id);
    for (const cityItem of list) {
      if (Number(cityItem?.level) !== 1 || !(Number(cityItem?.location_id) > 0)) continue;
      if (!versionOk(cityItem)) continue;
      if (!sameAddressUnitName(String(cityItem?.name || ""), cityName)) continue;
      if (cityItem?.parent_id && Number(cityItem.parent_id) !== stateLocationId) continue;
      pairs.push({ stateLocationId, cityLocationId: Number(cityItem.location_id) });
    }
  }
  const uniquePairs = [
    ...new Map(pairs.map((x) => [`${x.stateLocationId}|${x.cityLocationId}`, x])).values(),
  ];
  if (uniquePairs.length !== 1) {
    throw new Error(
      `Mã địa giới SPX không khớp duy nhất tuyến "${cityName}, ${provinceName}". App đã chặn đẩy đơn để tránh sai tuyến; hãy kiểm tra lại địa chỉ.`
    );
  }
  return uniquePairs[0];
}

// Chuẩn hóa chi tiết địa chỉ để so khớp CHÍNH XÁC: bỏ dấu/case/dấu câu
// và khoảng trắng thừa, nhưng giữ nguyên mọi chữ/số — "Số 1" và "Số 10"
// là hai địa chỉ khác nhau và không bao giờ khớp nhau.
export function normalizeSpxDetailAddress(detail: string): string {
  return bareAddressName(String(detail || ""))
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Chỉ tái dùng address_id trong sổ SPX khi bản ghi khớp CHÍNH XÁC cả
 * bốn: chi tiết địa chỉ, tỉnh/thành mới, phường/xã mới và SĐT (9 số
 * cuối). Thiếu bất kỳ trường nào, hoặc chỉ khớp một phần (substring),
 * đều không tái dùng — địa chỉ cũ trùng tên xã ở tỉnh khác, hay "Số 1"
 * so với "Số 10", từng làm vận đơn sai tuyến/nhầm nhà.
 */
export function findExactSpxAddressId(
  list: unknown,
  expected: { phone: string; detailAddress: string; state: string; city: string; type?: 1 | 2 }
): { addressId: string; addressPkId?: number } | null {
  const candidates = spxAddressBookCandidates(list, expected);
  const exact = candidates.find((c) => c.detail === candidates.expectedDetail);
  return exact ? { addressId: exact.addressId, addressPkId: exact.addressPkId } : null;
}

/**
 * Fallback only after SPX itself says the address already exists
 * (30010): a unique same-phone/province/ward record whose detail is
 * token-contained in the entered original (or vice versa). This is not
 * used for ordinary find-before-save reuse.
 */
export function findContainedSpxAddressId(
  list: unknown,
  expected: { phone: string; detailAddress: string; state: string; city: string; type?: 1 | 2 }
): { addressId: string; addressPkId?: number } | null {
  const candidates = spxAddressBookCandidates(list, expected);
  const detail = candidates.expectedDetail;
  const tokenContains = (haystack: string, needle: string) =>
    needle.split(" ").filter(Boolean).length >= 3 &&
    ` ${haystack} `.includes(` ${needle} `);
  const contained = candidates.rows.filter(
    (c) => tokenContains(detail, c.detail) || tokenContains(c.detail, detail)
  );
  const uniqueIds = new Set(contained.map((c) => c.addressId));
  if (contained.length > 0 && uniqueIds.size === 1) {
    return { addressId: contained[0].addressId, addressPkId: contained[0].addressPkId };
  }
  return null;
}

function spxAddressBookCandidates(
  list: unknown,
  expected: { phone: string; detailAddress: string; state: string; city: string; type?: 1 | 2 }
): {
  expectedDetail: string;
  rows: Array<{ addressId: string; addressPkId?: number; detail: string }>;
  find: (fn: (c: { detail: string }) => boolean) => { addressId: string; addressPkId?: number; detail: string } | undefined;
} {
  const phone9 = last9Digits(expected.phone);
  const detail = normalizeSpxDetailAddress(expected.detailAddress);
  const rows: Array<{ addressId: string; addressPkId?: number; detail: string }> = [];
  if (phone9.length === 9 && detail && expected.state && expected.city) {
    for (const it of Array.isArray(list) ? list : []) {
      if (!it?.address_id) continue;
      if (expected.type !== undefined && it?.type !== undefined && Number(it.type) !== expected.type) continue;
      if (last9Digits(String(it?.contact_phone || "")) !== phone9) continue;
      const itState = String(it?.province || it?.state || "");
      const itCity = String(it?.district || it?.city || "");
      if (!itState || !itCity) continue;
      if (!sameAddressUnitName(itState, expected.state)) continue;
      if (!sameAddressUnitName(itCity, expected.city)) continue;
      rows.push({
        addressId: String(it.address_id),
        addressPkId: it?.id ? Number(it.id) : undefined,
        detail: normalizeSpxDetailAddress(String(it?.detail || "")),
      });
    }
  }
  return {
    expectedDetail: detail,
    rows,
    find: (fn) => rows.find(fn),
  };
}

export function buildSpxAddressSearchBodies(
  type: 1 | 2,
  phone: string,
  pageCount: number
): Array<Record<string, unknown>> {
  const phone9 = last9Digits(phone);
  const bodies: Array<Record<string, unknown>> = [];
  if (phone9.length === 9) {
    bodies.push({
      type,
      query_type: 2,
      pageno: 1,
      count: 100,
      contact_phone: phone9,
    });
  }
  for (let pageno = 1; pageno <= Math.max(1, pageCount); pageno++) {
    bodies.push({ type, query_type: 2, pageno, count: 100 });
  }
  return bodies;
}

// Tìm address_id đã lưu trong sổ địa chỉ (khớp chính xác SĐT + chi tiết
// + tỉnh + xã; xem findExactSpxAddressId).
// type: 1 = địa chỉ người gửi, 2 = địa chỉ người nhận.
//
// Sổ địa chỉ của shop đã có hơn 100 bản ghi. Bản cũ chỉ gọi
// condition_search không phân trang nên SPX chỉ trả 20 dòng đầu; địa chỉ
// đúng nằm ngoài 20 dòng đó thì app báo không lấy được address_id dù
// spx.vn tạo đơn bình thường (ca 0093). Nay tìm theo contact_phone
// trước, rồi phân trang toàn bộ sổ (100/trang) và chỉ kết luận sau khi
// đã gom đủ ứng viên để kiểm tra tính duy nhất.
async function spxWebFindAddressId(
  cookie: string,
  type: 1 | 2,
  phone9: string,
  detailAddress: string,
  expected?: { state: string; city: string },
  allowContained = false
): Promise<{ addressId: string; addressPkId?: number } | null> {
  if (!expected) return null;
  const search = async (body: Record<string, unknown>) =>
    spxWebFetch(getSpxWebEndpoint("addressSearch"), {
      method: "POST",
      body,
      cookie,
    });
  const byId = new Map<string, any>();
  const collect = (data: any) => {
    for (const row of Array.isArray(data?.list) ? data.list : []) {
      const id = String(row?.address_id || row?.id || "");
      if (id && !byId.has(id)) byId.set(id, row);
    }
  };
  const expectedMatch = {
    phone: phone9,
    detailAddress,
    state: expected.state,
    city: expected.city,
    type,
  };

  if (last9Digits(phone9).length === 9) {
    const byPhone = await search({
      type,
      query_type: 2,
      pageno: 1,
      count: 100,
      contact_phone: last9Digits(phone9),
    });
    collect(byPhone);
    const foundByPhone =
      findExactSpxAddressId([...byId.values()], expectedMatch) ||
      (allowContained ? findContainedSpxAddressId([...byId.values()], expectedMatch) : null);
    if (foundByPhone) return foundByPhone;
    // An exact match must share the recipient phone, so when the phone
    // search returned its complete result set (total <= page size) the
    // full address-book pagination below cannot find another exact row.
    // Skipping it removes two slow calls from every push; pagination
    // still runs when the phone result set itself is truncated.
    const phoneTotal = Number(byPhone?.total || 0);
    const phoneRows = Array.isArray(byPhone?.list) ? byPhone.list.length : 0;
    if (phoneTotal <= 100 && phoneRows >= phoneTotal) return null;
  }

  const pageSize = 100;
  const maxPages = 50;
  for (let pageno = 1; pageno <= maxPages; pageno++) {
    const data = await search({ type, query_type: 2, pageno, count: pageSize });
    const list = Array.isArray(data?.list) ? data.list : [];
    collect(data);
    const total = Number(data?.total || 0);
    if (list.length < pageSize || (total > 0 && pageno * pageSize >= total)) break;
  }
  return (
    findExactSpxAddressId([...byId.values()], expectedMatch) ||
    (allowContained ? findContainedSpxAddressId([...byId.values()], expectedMatch) : null)
  );
}

// Lưu địa chỉ vào sổ địa chỉ, trả address_id. Nếu đã tồn tại (30010)
// thì tìm lại trong sổ. Trả null khi không lấy được address_id.
async function spxWebSaveAddress(
  cookie: string,
  type: 1 | 2,
  resolved: { state: string; stateLocationId: number; city: string; cityLocationId: number; detailAddress: string; phone: string },
  contactName: string,
  isDefault: boolean
): Promise<{ addressId: string; addressPkId?: number } | null> {
  const phone9 = last9Digits(resolved.phone);
  try {
    const data = await spxWebFetch(getSpxWebEndpoint("addressCreate"), {
      method: "POST",
      body: {
        type,
        contact_name: contactName,
        contact_phone: phone9,
        province: resolved.state,
        province_id: resolved.stateLocationId,
        district: resolved.city,
        district_id: resolved.cityLocationId,
        postal_code: "",
        detail: resolved.detailAddress,
        is_default: isDefault,
        is_default_return_address: isDefault,
        detail_address_instruction: "",
        unit_no: "",
        address_version: 2,
      },
      cookie,
      mutating: true,
    });
    const created = data || {};
    const addressId = created?.address_id || created?.data?.address_id;
    if (addressId) {
      const pk = created?.id || created?.data?.id;
      return { addressId: String(addressId), addressPkId: pk ? Number(pk) : undefined };
    }
  } catch (e: any) {
    // 30010 = địa chỉ đã tồn tại — không phải lỗi, đi tìm trong sổ.
    // Kết quả chưa rõ khi lưu cũng đi tìm bản ghi khớp chính xác trước;
    // không tìm thấy thì ném lại lỗi chưa rõ ở dưới.
    const msg = String(e?.message || "");
    const alreadyExists = e?.retcode === 30010 || /30010|already exists/i.test(msg);
    if (!alreadyExists && !isSpxUncertainOutcome(e)) throw e;
    const found = await spxWebFindAddressId(
      cookie,
      type,
      phone9,
      resolved.detailAddress,
      resolved,
      true
    );
    if (found) return found;
    if (!alreadyExists) {
      // Saving an address-book row is not creating a waybill. An
      // uncertain save must not lock the order as an uncertain shipment.
      const err = new Error(
        "Chưa rõ SPX đã lưu địa chỉ vào sổ địa chỉ hay chưa, nhưng chưa tạo vận đơn. Thử đẩy lại; app sẽ tìm lại địa chỉ khớp chính xác trước khi tạo."
      ) as Error & { code?: string; uncertain?: boolean };
      err.code = "SPX_ADDRESS_SAVE_UNKNOWN";
      err.uncertain = false;
      throw err;
    }
    return null;
  }
  return spxWebFindAddressId(cookie, type, phone9, resolved.detailAddress, resolved, true);
}

// Phân giải 1 địa chỉ text thô thành địa chỉ SPX đầy đủ (có address_id +
// location_id). rawText dạng portal dán: "Tên, SĐT, số nhà đường, phường, quận, tỉnh".
// type: 1 = người gửi (lưu mặc định), 2 = người nhận.
async function spxWebFuzzyAddress(cookie: string, rawText: string): Promise<any> {
  const q = new URLSearchParams({
    input: rawText,
    country: "VN",
    language: "vi",
    address_version: "2",
  });
  return spxWebFetch(`${getSpxWebEndpoint("fuzzySearch")}?${q.toString()}`, {
    method: "GET",
    cookie,
  });
}

async function spxWebResolveRouteAddress(
  cookie: string,
  input: {
    route: { province: string; ward: string };
    displayAddress: SpxDisplayAddress;
    phone: string;
    contactName: string;
    type: 1 | 2;
    isDefault: boolean;
    addressUncertainTag?: number;
  }
): Promise<SpxResolvedAddress> {
  const state = input.route.province;
  const city = input.route.ward;
  const detailAddress = input.displayAddress.detailAddress;
  const phone = normalizePortalPhone(input.phone);
  if (!state || !city || !detailAddress || last9Digits(phone).length !== 9) {
    throw new Error(
      `Địa chỉ ${input.type === 1 ? "lấy hàng" : "nhận hàng"} chưa đủ tỉnh/xã/số điện thoại để lấy mã tuyến SPX. Kiểm tra lại địa chỉ và số điện thoại.`
    );
  }
  const { stateLocationId, cityLocationId } = await spxWebGetLocationIds(cookie, state, city);
  const route = { state, stateLocationId, city, cityLocationId, detailAddress, phone };
  // Find-before-save: reuse only an exact phone + new province + new
  // ward + exact detail record. Fee checks therefore do not rewrite the
  // address book when the exact record already exists, and never set a
  // sender default (caller passes isDefault=false for fee mode).
  const existing = await spxWebFindAddressId(
    cookie,
    input.type,
    last9Digits(phone),
    detailAddress,
    { state, city }
  );
  const saved =
    existing ||
    (await spxWebSaveAddress(cookie, input.type, route, input.contactName, input.isDefault));
  if (!saved) {
    throw new Error(
      `Không lấy được mã địa chỉ SPX (address_id) cho tuyến "${city}, ${state}". Sổ địa chỉ SPX không có bản ghi khớp chính xác số điện thoại, tỉnh/xã và chi tiết; thử lại hoặc kiểm tra địa chỉ trên SPX.`
    );
  }
  return {
    addressId: saved.addressId,
    addressPkId: saved.addressPkId,
    state,
    stateLocationId,
    city,
    cityLocationId,
    detailAddress,
    displayAddress: input.displayAddress,
    phone,
    addressUncertainTag: Number(input.addressUncertainTag || 0),
  };
}

export async function spxWebResolveAddress(
  cookie: string,
  rawText: string,
  type: 1 | 2,
  contactName: string,
  isDefault: boolean,
  expected?: { province: string; ward: string; phone?: string; detail?: string },
  displayAddress?: SpxDisplayAddress
): Promise<SpxResolvedAddress> {
  const data = await spxWebFuzzyAddress(cookie, rawText);
  const d = data || {};
  const state = String(d.province || "").trim();
  const city = String(d.city || "").trim();
  const fuzzyDetailAddress = String(d.detailed_address || "").trim();
  const detailAddress = displayAddress?.detailAddress || fuzzyDetailAddress;
  const fuzzyPhone = normalizePortalPhone(String(d.phone || ""));
  const phone = expected?.phone ? normalizePortalPhone(expected.phone) : fuzzyPhone;
  if (!state || !city || !fuzzyDetailAddress || !detailAddress) {
    throw new Error(
      "Portal SPX không phân giải được địa chỉ đã nhập. Kiểm tra lại số nhà/đường, xã/phường, quận/huyện và tỉnh rồi thử lại."
    );
  }
  if (expected) assertSpxResolvedAddressMatches(expected, { state, city });
  if (
    expected?.phone &&
    fuzzyPhone &&
    last9Digits(fuzzyPhone) !== last9Digits(expected.phone)
  ) {
    throw new Error(
      "SPX phân giải địa chỉ sang số điện thoại khác với đơn. App đã chặn đẩy để tránh giao nhầm; kiểm tra lại số điện thoại và địa chỉ."
    );
  }
  if (expected?.detail) {
    const detailTokens = normalizeVietnamese(expected.detail)
      .split(" ")
      .filter((t) => /^\d+$/.test(t) || t.length >= 3);
    const detailedNorm = normalizeVietnamese(fuzzyDetailAddress);
    if (
      detailTokens.length &&
      !detailTokens.some((t) => ` ${detailedNorm} `.includes(` ${t} `))
    ) {
      throw new Error(
        "SPX phân giải địa chỉ nhưng chi tiết số nhà/đường không khớp địa chỉ đã nhập. App đã chặn đẩy để tránh sai tuyến; kiểm tra lại địa chỉ chi tiết."
      );
    }
  }
  return spxWebResolveRouteAddress(cookie, {
    route: { province: state, ward: city },
    displayAddress: displayAddress || {
      state,
      city,
      detailAddress,
      addressVersion: 2,
    },
    phone,
    contactName,
    type,
    isDefault,
    // Preserve SPX's own uncertainty signal; do not force it to zero
    // merely because the route matched an expectation.
    addressUncertainTag: Number(d.address_uncertain_tag || 0),
  });
}

// ---------- Kiểm tra + ước tính phí (batch_check_order) ----------
// Portal gọi khi bấm "Tạo đơn", TRƯỚC khi tạo. Trả về khối phí
// (esf_info, estimated_shipping_fee, ...) — phải gộp vào payload tạo
// đơn thì create mới parse được (thiếu là 2002). Gửi đúng 1 đơn dịch vụ
// Standard (53001); portal gửi thêm cả Instant (51019) nhưng chỉ dùng
// kết quả Standard. Trả về entry fee của product 53001.
export async function spxWebCheckOrder(cookie: string, payload: any): Promise<any> {
  const nonce = await getNonceToken(cookie);
  const data = await spxWebFetch(getSpxWebEndpoint("check"), {
    method: "POST",
    body: { list: [payload] },
    cookie,
    nonce,
  });
  const list = Array.isArray(data?.list) ? data.list : [];
  const entry = list.find((e: any) => Number(e?.product_id) === SPX_WEB_PRODUCT_ID) || list[0];
  if (!entry && Array.isArray(data?.fail_list) && data.fail_list[0]) {
    // Same envelope-0 + fail_list shape as batch_create_order: surface
    // the definite retcode so voucher/legacy-address fallbacks can run.
    const fail = data.fail_list[0];
    throw new SpxWebCheckError(
      Number(fail.retcode) || 0,
      fail.message || fail.detail || `Portal SPX từ chối kiểm tra phí (retcode ${fail.retcode}).`
    );
  }
  if (!entry) throw new Error("Portal SPX không trả về kết quả kiểm tra phí.");
  if (typeof entry.retcode === "number" && entry.retcode !== 0) {
    throw new SpxWebCheckError(
      entry.retcode,
      entry.message || `Portal SPX từ chối kiểm tra phí (retcode ${entry.retcode}).`
    );
  }
  return entry;
}

// Gộp khối phí từ batch_check_order vào payload tạo đơn (đúng các trường
// portal gộp — xem body thật bắt bằng CDP 03/12/2026).
export function mergeSpxFeeIntoPayload(payload: any, fee: any): any {
  const out = JSON.parse(JSON.stringify(payload));
  const pick = (k: string) => (fee?.[k] !== undefined ? fee[k] : undefined);
  const feeFields = [
    "estimated_shipping_fee", "basic_shipping_fee", "cod_service_fee",
    "insurance_service_fee", "vat_fee", "esf_info", "estimated_distance",
    "need_peak_time_fee", "remote_area_fee", "discount_shipping_fee",
    "shipping_fee_voucher", "basic_shipping_fee_without_discount",
    "estimated_shipping_fee_without_voucher", "total_bsf",
    "additional_service_fee", "mutual_check_service_fee",
    "try_on_service_fee", "partial_delivery_service_fee", "coin_tag",
    "edt_info", "voucher_code", "account_voucher_id", "payment_role",
    "payment_type", "scfs_order_id", "is_address_adjustment",
    "estimated_total_discount", "exchange_service_fee",
  ];
  for (const k of feeFields) {
    const v = pick(k);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

// ---------- Mã giảm phí vận chuyển SPX (voucher) ----------
// Portal tự áp mã giảm trial tháng của shop khi tạo đơn (giảm 4000đ,
// vd tháng 12/2026 mã VOCMKT297... — KHÔNG hardcode mã nào ở đây, mã lấy
// từ list_voucher trước mỗi lần tạo/check). Cơ chế đã kiểm chứng live
// 03/12/2026: list_voucher → available_voucher_list → gửi voucher_code +
// account_voucher_id:"0" kèm payload check → check trả phí SAU giảm
// (estimated 11000, shipping_fee_voucher "4000") → gộp khối phí vào payload
// tạo (mergeSpxFeeIntoPayload đã copy sẵn voucher_code) → tạo ra vận đơn
// phí thực thu 11000. Mã hết hạn/không hợp lệ SPX trả retcode 20402 —
// khi đó RƠI VỀ tạo không mã (phí đủ 15000), TUYỆT ĐỐI không làm hỏng
// tạo vận đơn vì mã giảm.
export interface SpxVoucher {
  voucherCode: string;
  accountVoucherId: string;
  shippingFeeVoucher: number;
  voucherName?: string;
  discountAmount?: number;
  endTime?: number;
  // Mã instance của riêng đơn này (lấy từ check_voucher) — create BẮT
  // BUỘC phải gửi kèm, thiếu là SPX báo "voucher info invalid".
  instanceId?: string;
}

// Đổi payload check/tạo đơn sang dạng order_info mà list_voucher /
// check_voucher cần (khác cấu trúc payload tạo đơn: pickup_info +
// deliver_info lồng nhau, SĐT người nhận 9 số KHÔNG mã nước 84 —
// portal gửi "907070454" cho SĐT 84907070454).
export function buildVoucherOrderInfo(payload: any): any {
  const sender = payload?.sender_info || {};
  const deliver = payload?.deliver_info || {};
  const parcel = payload?.parcel_info || {};
  const fulfill = payload?.fulfillment_info || {};
  const phone9 = (p: string) => {
    const d = String(p || "").replace(/\D/g, "");
    if (d.startsWith("84") && d.length > 9) return d.slice(2);
    if (d.startsWith("0")) return d.slice(1);
    return d;
  };
  return {
    product_id: SPX_WEB_PRODUCT_ID,
    weight: Number(parcel.parcel_weight) || 0,
    express_insured_value: Number(parcel.express_insured_value) || 0,
    pickup_info: {
      state: sender.sender_state || "",
      city: sender.sender_city || "",
      ...(sender.sender_district ? { district: sender.sender_district } : {}),
      detail_address: sender.sender_detail_address || "",
      address_version: sender.sender_address_version ?? 2,
    },
    pickup_postcode: "",
    deliver_info: {
      state: deliver.deliver_state || "",
      city: deliver.deliver_city || "",
      ...(deliver.deliver_district ? { district: deliver.deliver_district } : {}),
      detail_address: deliver.deliver_detail_address || "",
      address_version: deliver.deliver_address_version ?? 2,
    },
    deliver_phone: phone9(deliver.deliver_phone || ""),
    payment_role: 1,
    delivery_postcode: "",
    collect_type: Number(fulfill.collect_type) || 1,
    allow_mutual_check: Number(fulfill.allow_mutual_check) || 0,
    allow_try_on: Number(fulfill.allow_try_on) || 0,
    allow_partial_delivery: Number(fulfill.allow_partial_delivery) || 0,
    allow_exchange: Number(fulfill.allow_exchange) || 0,
    rider_call_before_partial_delivery:
      fulfill.rider_call_before_partial_delivery === undefined
        ? 1
        : Number(fulfill.rider_call_before_partial_delivery) || 0,
    vas_info: {},
    insurance_collect: Number(fulfill.insurance_collection) || 1,
  };
}

// Hỏi SPX mã giảm đang áp được cho đơn này. KHÔNG BAO GIỜ throw —
// lỗi/mất mạng/hết mã thì trả [] để luồng tạo đơn chạy tiếp không mã.
export async function spxWebListAvailableVouchers(
  cookie: string,
  orderInfo: any
): Promise<SpxVoucher[]> {
  try {
    const data = await spxWebFetch(getSpxWebEndpoint("voucherList"), {
      method: "POST",
      body: { order_info: orderInfo },
      cookie,
    });
    const list = Array.isArray(data?.available_voucher_list)
      ? data.available_voucher_list
      : [];
    return list
      .map((v: any) => ({
        voucherCode: String(v?.voucher_code || ""),
        accountVoucherId: String(v?.account_voucher_id ?? "0"),
        shippingFeeVoucher: Number(v?.shipping_fee_voucher) || 0,
        voucherName: v?.voucher_name ? String(v.voucher_name) : undefined,
        discountAmount: Number(v?.discount_amount) || undefined,
        endTime: Number(v?.end_time) || undefined,
      }))
      .filter((v: SpxVoucher) => !!v.voucherCode);
  } catch (e) {
    console.warn("[SPX voucher] list_voucher thất bại, tạo đơn không mã:", (e as any)?.message || e);
    return [];
  }
}

// Kiểm tra 1 mã có áp được cho đơn này không + lấy voucher_instance_id
// (create bắt buộc gửi kèm). Throw khi mã không áp được — caller tự rơi
// về luồng không mã.
export async function spxWebCheckVoucher(
  cookie: string,
  voucher: SpxVoucher,
  orderInfo: any
): Promise<string> {
  const data = await spxWebFetch(getSpxWebEndpoint("voucherCheck"), {
    method: "POST",
    body: {
      voucher_code: voucher.voucherCode,
      account_voucher_id: voucher.accountVoucherId,
      order_info: orderInfo,
    },
    cookie,
  });
  const instanceId = String(data?.voucher_instance_id || "");
  if (!instanceId) {
    throw new Error("Portal SPX không trả về voucher_instance_id cho mã giảm.");
  }
  return instanceId;
}

// Chọn mã tốt nhất: giảm phí ship nhiều nhất. Chỉ lấy mã còn giảm được
// tiền ship (shipping_fee_voucher > 0) và còn hạn (nếu SPX trả end_time).
export function pickBestSpxVoucher(list: SpxVoucher[]): SpxVoucher | null {
  const now = Math.floor(Date.now() / 1000);
  const usable = (list || []).filter(
    (v) =>
      v &&
      v.voucherCode &&
      v.shippingFeeVoucher > 0 &&
      (!v.endTime || v.endTime > now)
  );
  if (!usable.length) return null;
  usable.sort((a, b) => b.shippingFeeVoucher - a.shippingFeeVoucher);
  return usable[0];
}

// Lỗi có liên quan tới mã giảm không (mã hết hạn/không hợp lệ: 20402).
export function isVoucherError(e: any): boolean {
  return Number((e as any)?.retcode ?? (e as any)?.retCode) === 20402 && !isSpxUncertainOutcome(e);
}

// Khối phí check có thực sự được giảm không (tránh trường hợp check echo
// lại mã nhưng không trừ tiền — khi đó bỏ mã khỏi payload tạo).
export function feeHasVoucherDiscount(fee: any): boolean {
  if (!fee) return false;
  return (
    Number(fee.shipping_fee_voucher) > 0 ||
    Number(fee.estimated_total_discount) > 0 ||
    (Number(fee.estimated_shipping_fee) > 0 &&
      Number(fee.basic_shipping_fee) > 0 &&
      Number(fee.estimated_shipping_fee) < Number(fee.basic_shipping_fee))
  );
}

// ---------- Payload tạo đơn — KHỚP BODY THẬT PORTAL ----------
// Body thật portal gửi khi tạo 1 đơn trên trang single-order/create —
// BẮT ĐƯỢC bằng CDP 03/12/2026 (đơn test VN265032273570896M /
// SPXVN06380046353C, retcode 0, đã hủy ngay sau đó). Endpoint V1.
// Các điểm KHÁC với bản cũ (nguyên nhân 2001 "param is invalid"):
//  1) Endpoint v1, KHÔNG phải v2 (v2 là luồng khác, body khác).
//  2) create_method = 1 (bản cũ gửi 0).
//  3) KHÔNG gửi order_source (bản cũ gửi 100008).
//  4) payment_role = 1 (bản cũ gửi 2).
//  5) COD: body test bắt được gửi cod_collection = 0, cod_amount = 0 vì
//     đơn test đó tạo không kèm COD. Tài khoản shop HỖ TRỢ COD thật
//     (13/20 đơn SPX gần nhất có cod_collection = 1). Xem SPX_COD_SUPPORTED.
//  6) Portal mặc định địa chỉ mới 2 cấp (address_version = 2), nhưng yêu
//     cầu của shop là giữ địa chỉ cũ: payload gửi state/city/district/
//     detail_address theo địa giới cũ, address_version = 0; location_id/
//     address_id tương đương địa giới mới chỉ để định tuyến.
//  7) customer_tracking_no = "" (bản cũ gửi mã đơn "0001").
//  8) item_weight là chuỗi SỐ NGUYÊN "100" (bản cũ "100.0").
//  9) parcel_item_name = tên món ĐẦU TIÊN (bản cũ nối tên + số lượng).
// 10) KHÔNG gửi kích thước kiện (parcel_length/width/height/volume),
//     payment_method_forward/rts, actual_collect_type,
//     high_value_processing_collection (portal không gửi).
// 11) Thêm: parcel_category = 0, vas_info = {}, pickup_time_range,
//     rider_call_before_partial_delivery = 1, deliver_instruction = "",
//     address_uncertain_tag = 0, deliver_unit_no/sender_unit_no = "".
// 12) App gửi location_id/address_id đã phân giải đúng tuyến; các mã này
//     không thay thế địa chỉ hiển thị gốc trong state/city/district/detail.
// SĐT chuẩn hóa dạng 84 + 9 số (11 số) như portal lưu. Cân nặng parcel
// tính bằng kg (số thập phân). item_list: item_weight/item_price là CHUỖI.

// Shop ĐÃ hỗ trợ COD trên tài khoản SPX — xác minh 03/12/2026: 13/20 đơn
// SPX thật gần nhất có cod_collection = 1, cod_amount 96.000–222.000đ
// (tra list_all_order; các đơn này có order_source = 100008,
// create_method = 0 — luồng qua Pancake/API chính thức). NHƯNG đường
// portal/cookie của app HIỆN KHÔNG tạo được đơn COD: SPX trả
// "Can not create COD order due to bank not verified" (đã thử cả
// create_method = 1 lẫn 0 + order_source = 100008, đều lỗi y hệt).
// Nguyên nhân: trên portal SPX tài khoản này CHƯA có tài khoản ngân
// hàng nào (bank_info/search total = 0). Đơn COD trên Pancake vẫn chạy
// vì Pancake đi đường API chính thức, không qua kiểm tra này của portal.
// Để true: app gửi cod_collection = 1, cod_amount = tiền COD của đơn —
// đơn COD đẩy từ app sẽ BÁO LỖI RÕ (không tạo vận đơn) thay vì lẳng lặng
// tạo thành đơn không thu hộ. Khi anh đã thêm + xác minh tài khoản ngân
// hàng trên portal SPX thì đường này mới tạo được đơn COD.
// (cod_collection = 1, cod_amount = tiền COD của đơn).
const SPX_COD_SUPPORTED = true;

// Nối địa chỉ chi tiết kiểu portal: [số nhà/đường, phường/xã, quận/huyện]
// (portal đưa cả phần hành chính vào detail_address), tránh trùng lặp.
function joinDetail(parts: string[]): string {
  const out: string[] = [];
  for (const p of parts) {
    const t = (p || "").trim();
    if (!t) continue;
    if (out.length && tokenContainsAddressPhrase(out.join(", "), t)) continue;
    out.push(t);
  }
  return out.join(", ");
}

function originalDisplayAddress(input: {
  state: string;
  city: string;
  district?: string;
  detail: string;
  originalAddress?: string;
}): SpxDisplayAddress {
  const state = (input.state || "").trim();
  const city = (input.city || "").trim();
  const district = (input.district || "").trim();
  const detail = (input.detail || "").trim();
  // Có đủ tỉnh + huyện + xã là địa chỉ cũ 3 cấp: giữ nguyên, không tự
  // đổi sang địa giới mới. Chỉ khi không có huyện mới coi là địa chỉ mới.
  if (state && city && district) {
    return {
      state,
      city,
      district,
      detailAddress: (input.originalAddress || "").trim() || joinDetail([detail, district, city, state]),
      addressVersion: 0,
    };
  }
  return {
    state,
    city: district || city,
    detailAddress: (input.originalAddress || "").trim() || joinDetail([detail, district || city, state]),
    addressVersion: 2,
  };
}

function displayAddressForConverted(
  input: {
    state: string;
    city: string;
    district?: string;
    detail: string;
    originalAddress?: string;
  },
  converted: { province: string; ward: string; converted: boolean } | null
): SpxDisplayAddress {
  // Địa chỉ đã theo địa giới mới: city là phường/xã mới, không giữ huyện
  // cũ còn sót (vd Hồ Chí Minh + Tân Uyên + Bình Cơ) trong payload.
  if (converted && !converted.converted) {
    return {
      state: converted.province,
      city: converted.ward,
      detailAddress:
        (input.originalAddress || "").trim() ||
        joinDetail([input.detail, converted.ward, converted.province]),
      addressVersion: 2,
    };
  }
  return originalDisplayAddress(input);
}

export function buildSpxDeliverFallbackPayload(
  payload: any,
  converted: { province: string; ward: string; converted: boolean } | null,
  senderConverted?: { province: string; ward: string; converted: boolean } | null
): any {
  const out = JSON.parse(JSON.stringify(payload));
  if (converted?.converted) {
    out.deliver_info.deliver_state = converted.province;
    out.deliver_info.deliver_city = converted.ward;
    delete out.deliver_info.deliver_district;
    out.deliver_info.deliver_address_version = 2;
  }
  // Địa chỉ lấy hàng cũng là địa chỉ cũ; nếu SPX từ chối trường địa chỉ
  // cũ thì đổi riêng trường tuyến người gửi tương tự, detail giữ nguyên.
  if (senderConverted?.converted && out.sender_info) {
    out.sender_info.sender_state = senderConverted.province;
    out.sender_info.sender_city = senderConverted.ward;
    delete out.sender_info.sender_district;
    out.sender_info.sender_address_version = 2;
  }
  // Giữ nguyên deliver_detail_address địa chỉ cũ; chỉ đổi trường tỉnh/xã
  // định tuyến khi SPX từ chối trường địa chỉ cũ ở batch_check_order.
  return out;
}

export function isUnsupportedCodDeliverAddressError(error: unknown): boolean {
  const e = error as any;
  // Only a definite SPX rejection carrying retcode 120023 may trigger
  // the new-routing-fields fallback. A message that merely mentions
  // the code, or an uncertain outcome, must never switch the address
  // fields the user entered.
  return e?.retcode === 120023 && !isSpxUncertainOutcome(e);
}

// Ngoài 120023, SPX còn trả 2501 "location not found" khi trường
// tỉnh/huyện/xã cũ không còn trong danh mục địa giới mới, dù
// location_id/address_id đã đúng tuyến. Cả hai đều là từ chối chắc
// chắn ở batch_check (chưa tạo vận đơn) nên thử lại bằng trường tuyến
// mới, detail vẫn giữ địa chỉ cũ, là an toàn.
export function isSpxLegacyAddressFallbackError(error: unknown): boolean {
  const e = error as any;
  return (e?.retcode === 120023 || e?.retcode === 2501) && !isSpxUncertainOutcome(e);
}

export function buildWebCreatePayload(
  input: SpxCreateInput,
  sender: SpxSenderInfo,
  pickupTime?: number,
  resolved?: { sender: SpxResolvedAddress; deliver: SpxResolvedAddress }
) {
  const firstItemName = input.items[0]?.name || "Hàng hóa";
  // Giá trị bưu gửi = tổng giá trị hàng (portal gửi 101000 = 55000+46000
  // dù COD = 0 — giá trị bảo hiểm độc lập với COD).
  const insuredValue = input.items.reduce(
    (s, it) => s + Math.round(it.price) * (Number(it.quantity) || 1),
    0
  );
  const parcelValue = insuredValue > 0 ? insuredValue : Math.round(input.codAmount || 0);
  // Remaining collectable amount is the source of truth, regardless of
  // the payment-method label (partial transfer still leaves COD).
  const useCod = SPX_COD_SUPPORTED && Number(input.codAmount || 0) > 0;
  // Trường hiển thị giữ nguyên địa chỉ gốc anh điền. Địa giới mới tương
  // đương chỉ nằm ở location_id/address_id để SPX định tuyến đúng; không
  // ghi đè state/city/district/detail_address thành tỉnh/xã mới.
  const senderDisplay =
    resolved?.sender.displayAddress ||
    originalDisplayAddress({
      state: sender.state,
      city: sender.city,
      district: sender.district,
      detail: sender.detailAddress,
    });
  const deliverDisplay =
    resolved?.deliver.displayAddress ||
    originalDisplayAddress({
      state: input.deliverState,
      city: input.deliverCity,
      district: input.deliverDistrict,
      detail: input.deliverDetail,
      originalAddress: input.deliverOriginalAddress,
    });
  return {
    base_info: {
      order_type: 1,
      product_id: SPX_WEB_PRODUCT_ID,
      three_pl_name: "SPX",
      product_name: "Standard Service",
      create_method: 1,
    },
    sender_info: {
      sender_name: sender.name,
      sender_phone: resolved?.sender.phone || normalizePortalPhone(sender.phone),
      sender_country: "VN",
      sender_state: senderDisplay.state,
      ...(resolved?.sender.stateLocationId ? { sender_state_location_id: resolved.sender.stateLocationId } : {}),
      sender_city: senderDisplay.city,
      ...(resolved?.sender.cityLocationId ? { sender_city_location_id: resolved.sender.cityLocationId } : {}),
      ...(senderDisplay.district ? { sender_district: senderDisplay.district } : {}),
      ...(resolved?.sender.addressId ? { sender_address_id: resolved.sender.addressId } : {}),
      sender_post_code: "",
      sender_detail_address: senderDisplay.detailAddress,
      sender_unit_no: "",
      sender_address_version: senderDisplay.addressVersion,
    },
    fulfillment_info: {
      cod_collection: useCod ? 1 : 0,
      cod_amount: useCod ? Math.round(input.codAmount) : 0,
      collect_type: 1,
      deliver_type: 1,
      insurance_collection: 1,
      is_pickup_weight: 1,
      payment_role: 1,
      // Giao một phần: mặc định BẬT khi tính phí/tạo vận đơn mới,
      // chỉ tắt khi truyền rõ false; đơn 1 sản phẩm tự tắt.
      allow_partial_delivery: effectiveSpxPartialDelivery(
        input.allowPartialDelivery,
        input.items
      )
        ? 1
        : 0,
      allow_exchange: 0,
      rider_call_before_partial_delivery: 1,
      // Đồng kiểm: mặc định BẬT (khách xem hàng, không thử); chỉ tắt khi
      // input truyền rõ false. Payload này dùng chung cho batch_check và
      // batch_create nên phí đồng kiểm (nếu SPX tính) nằm trong khối phí
      // check và được gộp nguyên vào payload tạo. Thử hàng luôn 0.
      allow_try_on: 0,
      allow_mutual_check: input.allowMutualCheck === false ? 0 : 1,
      pickup_time: pickupTime ?? Math.floor(Date.now() / 1000) + 24 * 3600,
      pickup_time_range_id: 1,
      pickup_time_range: "10h đến trước 18h",
    },
    deliver_info: {
      deliver_name: input.customerName,
      deliver_phone: resolved?.deliver.phone || normalizePortalPhone(input.customerPhone),
      deliver_country: "VN",
      deliver_state: deliverDisplay.state,
      ...(resolved?.deliver.stateLocationId ? { deliver_state_location_id: resolved.deliver.stateLocationId } : {}),
      deliver_city: deliverDisplay.city,
      ...(resolved?.deliver.cityLocationId ? { deliver_city_location_id: resolved.deliver.cityLocationId } : {}),
      ...(deliverDisplay.district ? { deliver_district: deliverDisplay.district } : {}),
      ...(resolved?.deliver.addressId ? { deliver_address_id: resolved.deliver.addressId } : {}),
      deliver_post_code: "",
      deliver_detail_address: deliverDisplay.detailAddress,
      deliver_unit_no: "",
      deliver_address_version: deliverDisplay.addressVersion,
      deliver_instruction: input.deliverInstruction ? input.deliverInstruction.slice(0, 256) : "",
      address_uncertain_tag: resolved?.deliver.addressUncertainTag ?? 0,
    },
    parcel_info: {
      parcel_category: 0,
      parcel_weight: input.totalWeightGrams / 1000,
      parcel_item_quantity: input.items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0),
      customer_tracking_no: "",
      parcel_item_name: firstItemName,
      express_insured_value: parcelValue,
      item_list: input.items.map((it) => ({
        item_name: it.name,
        // Portal gửi item_weight dạng chuỗi SỐ NGUYÊN "100" (không ".0").
        item_weight: String(Math.round(it.weightGrams)),
        item_price: String(Math.round(it.price)),
        item_quantity: Number(it.quantity),
        item_picture: "",
        item_code: it.sku || "",
      })),
    },
    vas_info: {},
  };
}

export interface SpxCookieCreateResult {
  trackingNo: string;
  orderSn?: string;
  fee?: number;
  basicFee?: number;
  // Mã giảm đã áp thành công (nếu có) + số tiền được giảm — để route/modal
  // hiện cho anh thấy phí đã trừ mã. Không có mã thì 2 trường này rỗng/0.
  voucherCode?: string;
  voucherDiscount?: number;
  trackingLink?: string;
  // Đồng kiểm đã gửi SPX + phí đồng kiểm SPX trả về trong khối phí
  // batch_check (undefined khi SPX không trả trường phí — không bịa).
  allowMutualCheck: boolean;
  mutualCheckFee?: number;
  allowPartialDelivery: boolean;
  partialDeliveryFee?: number;
  verifyMismatch?: string;
  raw: any;
}

export interface SpxCookieFeeResult {
  fee: any; // khối phí thô từ batch_check_order (estimated/basic/vat/...)
  voucherCode?: string;
  voucherDiscount?: number;
  allowMutualCheck: boolean;
  mutualCheckFee?: number;
  allowPartialDelivery: boolean;
  partialDeliveryFee?: number;
}

// Phân giải địa chỉ + dựng payload tạo đơn (dùng chung cho tạo đơn và
// ước tính phí — để 2 đường không lệch nhau).
type ConvertedForSpx = ConvertedAddress & { addressUncertainTag: number };

interface NormalizedSpxAddressInput {
  province: string;
  district: string;
  ward: string;
  detail: string;
  originalAddress: string;
  displayAddress: SpxDisplayAddress;
}

/**
 * Recipient fields are province/district/ward (district may be empty
 * for new 2-level). Sender config is province/city/district where city
 * is district for old addresses and ward for new 2-level addresses.
 * Normalize both without rewriting the entered original address.
 */
function normalizeSpxAddressInput(input: {
  state: string;
  city?: string;
  district?: string;
  detail: string;
  originalAddress?: string;
}): NormalizedSpxAddressInput {
  const province = (input.state || "").trim();
  const city = (input.city || "").trim();
  const districtField = (input.district || "").trim();
  const detail = (input.detail || "").trim();
  let district = "";
  let ward = "";
  if (city && districtField) {
    district = city;
    ward = districtField;
  } else if (districtField) {
    ward = districtField;
  } else if (city) {
    const newProvinceCode = newProvinceCodeFromDisplay(province);
    if (newProvinceCode && findNewWard(newProvinceCode, city)) {
      ward = city;
    } else {
      district = city;
    }
  }
  const originalAddress =
    (input.originalAddress || "").trim() ||
    joinDetail([detail, ward, district, province]);
  const displayAddress: SpxDisplayAddress =
    district && ward
      ? { state: province, city: district, district: ward, detailAddress: originalAddress, addressVersion: 0 }
      : ward
        ? { state: province, city: ward, detailAddress: originalAddress, addressVersion: 2 }
        : district
          ? { state: province, city: district, detailAddress: originalAddress, addressVersion: 0 }
          : { state: province, city: "", detailAddress: originalAddress, addressVersion: 2 };
  return { province, district, ward, detail, originalAddress, displayAddress };
}

/**
 * Exact legacy conversion is deterministic. Every other case mirrors
 * spx.vn: fuzzy-search the complete entered address, but accept only a
 * proven route candidate from the entered old district/province whose
 * detailed address still evidences the entered ward/district/province
 * and detail. Two queries (with contact and address-only) must agree.
 * Same-named wards in another district/province are blocked with the
 * concrete returned route, never guessed.
 */
async function convertAddressForSpx(
  cookie: string,
  input: NormalizedSpxAddressInput & {
    contactName: string;
    contactPhone: string;
    role: "lấy hàng" | "nhận hàng";
  }
): Promise<ConvertedForSpx> {
  if (input.ward) {
    try {
      const exact = convertLegacyAddress({
        province: input.province,
        district: input.district,
        ward: input.ward,
      });
      if (exact) return { ...exact, addressUncertainTag: 0 };
    } catch (e) {
      if (!(e instanceof AmbiguousLegacyAddressError)) throw e;
      // Split ward: fall through to full-address fuzzy below.
    }
    // A split ward whose entered detail identifies its residential
    // village/team has a proven route even when SPX fuzzy search maps
    // the old district name to a same-named new commune (order 0159:
    // Doi 9, Xa Dai Ang, Huyen Thanh Tri -> SPX returned Xa Thanh Tri,
    // while Doi 9/Thon Dai Ang belongs to Xa Ngoc Hoi). The entered
    // old address stays in the display fields; only routing uses this.
    const detailRoute = splitLegacyAddressDetailRoute({
      province: input.province,
      district: input.district,
      ward: input.ward,
      detail: input.detail,
      originalAddress: input.originalAddress,
    });
    if (detailRoute) return { ...detailRoute, addressUncertainTag: 0 };
  }

  const candidates = (input.ward && input.district
    ? splitLegacyAddressCandidates({
        province: input.province,
        district: input.district,
        ward: input.ward,
      }) ||
      legacyDistrictRouteCandidates({
        province: input.province,
        district: input.district,
        ward: input.ward,
      })
    : input.ward
      ? legacyProvinceWardCandidates({ province: input.province, ward: input.ward })
      : input.district
        ? legacyDistrictRouteCandidates({
            province: input.province,
            district: input.district,
          })
        : []) || [];

  const enteredAdmin = [input.ward, input.district, input.province]
    .filter(Boolean)
    .join(", ");
  if (!candidates.length) {
    throw new Error(
      `Địa chỉ ${input.role} "${enteredAdmin}" không khớp một tuyến tỉnh/xã nào đã chứng minh được (có thể sai xã, huyện hoặc tỉnh, hoặc thiếu xã). App đã chặn đẩy để tránh sai tuyến; kiểm tra lại xã/phường, quận/huyện và tỉnh, hoặc nhập địa chỉ mới 2 cấp.`
    );
  }

  const addressOnly = input.originalAddress;
  const withContact = [input.contactName, input.contactPhone, addressOnly]
    .filter(Boolean)
    .join(", ");
  const [first, second] = await Promise.all([
    spxWebFuzzyAddress(cookie, withContact),
    spxWebFuzzyAddress(cookie, addressOnly),
  ]);

  const evaluate = (data: any): { route: ConvertedAddress; uncertain: number } | { error: string } => {
    const province = String(data?.province || "").trim();
    const ward = String(data?.city || "").trim();
    const detailed = String(data?.detailed_address || "").trim();
    const returned = [ward, province].filter(Boolean).join(", ") || "không rõ tuyến";
    const candidate = candidates.find(
      (c) => sameAddressUnitName(c.province, province) && sameAddressUnitName(c.ward, ward)
    );
    if (!candidate) {
      return {
        error: `SPX trả tuyến "${returned}", không thuộc các tuyến đã chứng minh của "${enteredAdmin}"`,
      };
    }
    const wardEvidence = input.ward
      ? Boolean(
          matchSplitLegacyAddressCandidate(
            [candidate],
            { province, ward, detailedAddress: detailed },
            input.ward
          )
        )
      : false;
    if (input.ward && !wardEvidence) {
      return {
        error: `địa chỉ SPX trả về không còn chứa xã/phường cũ "${input.ward}"`,
      };
    }
    const districtEvidence = input.district
      ? tokenContainsAddressPhrase(detailed, input.district) ||
        tokenContainsAddressPhrase(detailed, bareAddressName(input.district))
      : false;
    const provinceEvidence =
      tokenContainsAddressPhrase(detailed, input.province) ||
      tokenContainsAddressPhrase(detailed, bareAddressName(input.province)) ||
      tokenContainsAddressPhrase(detailed, candidate.province) ||
      tokenContainsAddressPhrase(detailed, bareAddressName(candidate.province));
    // SPX detailed_address sometimes truncates the old district/province
    // (0117 omits province; 0121 ends at "Quận"). The candidate is
    // already restricted to proven routes of the entered old district,
    // both fuzzy queries must agree, and detail tokens are checked
    // below. Require ward evidence plus at least one more admin/detail
    // signal instead of demanding every admin level verbatim.
    const adminEvidenceCount = [wardEvidence, districtEvidence, provinceEvidence].filter(Boolean).length;
    if (input.ward && adminEvidenceCount < 1) {
      return { error: "địa chỉ SPX trả về thiếu bằng chứng xã/huyện/tỉnh cũ" };
    }
    if (!input.ward && !(districtEvidence && (provinceEvidence || input.detail))) {
      return {
        error: `địa chỉ SPX trả về không còn chứa quận/huyện cũ "${input.district}" kèm tỉnh/chi tiết để chứng minh tuyến`,
      };
    }
    const fuzzyPhone = String(data?.phone || "");
    if (fuzzyPhone && last9Digits(fuzzyPhone) !== last9Digits(input.contactPhone)) {
      return { error: "SPX phân giải sang số điện thoại khác với đơn" };
    }
    if (input.detail) {
      const detailTokens = normalizeVietnamese(input.detail)
        .split(" ")
        .filter((t) => /^\d+$/.test(t) || t.length >= 3);
      const detailedNorm = normalizeVietnamese(detailed);
      if (
        detailTokens.length &&
        !detailTokens.some((t) => ` ${detailedNorm} `.includes(` ${t} `))
      ) {
        return { error: "chi tiết số nhà/đường SPX trả về không khớp địa chỉ đã nhập" };
      }
    }
    return {
      route: candidate,
      uncertain: Number(data?.address_uncertain_tag || 0),
    };
  };

  const a = evaluate(first);
  const b = evaluate(second);
  if (
    !("error" in a) &&
    !("error" in b) &&
    sameAddressUnitName(a.route.province, b.route.province) &&
    sameAddressUnitName(a.route.ward, b.route.ward)
  ) {
    return {
      ...a.route,
      addressUncertainTag: Math.max(a.uncertain, b.uncertain),
    };
  }

  // SPX fuzzy search traps on old province/district names that are now
  // new ward names: order 0169 "Phuong Cong Hoa, Thanh pho Chi Linh,
  // Hai Duong" resolves to "Phuong Hai Duong", and the new-province
  // variant to "Phuong Chi Linh" (same class as Dai Ang -> Xa Thanh
  // Tri, order 0159). Two disambiguating queries remove the trap names:
  // street detail + new province, and street detail + old ward + bare
  // old district. Accept only when both agree on one proven candidate
  // route, the ward/district query still evidences the entered old
  // ward, and the street detail survives in both results.
  if (input.ward && input.district && input.detail) {
    const candidateProvinces = [...new Set(candidates.map((c) => c.province))];
    const bareDistrict = input.district
      .replace(/^(thành phố|thị xã|quận|huyện|tp\.?)\s+/i, "")
      .trim();
    if (candidateProvinces.length === 1 && bareDistrict) {
      const [detailData, wardData] = await Promise.all([
        spxWebFuzzyAddress(cookie, `${input.detail}, ${candidateProvinces[0]}`),
        spxWebFuzzyAddress(
          cookie,
          `${input.detail}, ${input.ward}, ${bareDistrict}`
        ),
      ]);
      const routeOf = (data: any) =>
        candidates.find(
          (c) =>
            sameAddressUnitName(c.province, String(data?.province || "")) &&
            sameAddressUnitName(c.ward, String(data?.city || ""))
        ) || null;
      const detailRoute = routeOf(detailData);
      const wardRoute = routeOf(wardData);
      const detailTokens = normalizeVietnamese(input.detail)
        .split(" ")
        .filter((t) => /^\d+$/.test(t) || t.length >= 3);
      const detailSurvives = (data: any) => {
        const detailedNorm = normalizeVietnamese(
          String(data?.detailed_address || "")
        );
        return (
          !detailTokens.length ||
          detailTokens.some((t) => ` ${detailedNorm} `.includes(` ${t} `))
        );
      };
      if (
        detailRoute &&
        wardRoute &&
        sameAddressUnitName(detailRoute.province, wardRoute.province) &&
        sameAddressUnitName(detailRoute.ward, wardRoute.ward) &&
        matchSplitLegacyAddressCandidate(
          [wardRoute],
          {
            province: String(wardData?.province || ""),
            ward: String(wardData?.city || ""),
            detailedAddress: String(wardData?.detailed_address || ""),
          },
          input.ward
        ) &&
        detailSurvives(detailData) &&
        detailSurvives(wardData)
      ) {
        return {
          ...detailRoute,
          addressUncertainTag: Math.max(
            Number(detailData?.address_uncertain_tag || 0),
            Number(wardData?.address_uncertain_tag || 0)
          ),
        };
      }
    }
  }

  if ("error" in a || "error" in b) {
    const reason = "error" in a ? a.error : (b as { error: string }).error;
    throw new Error(
      `Địa chỉ ${input.role} "${enteredAdmin}" chưa xác định được tuyến an toàn: ${reason}. App đã chặn đẩy để tránh trùng tên xã sai tuyến; kiểm tra lại số nhà/đường, xã/phường, quận/huyện và tỉnh, hoặc nhập địa chỉ mới 2 cấp.`
    );
  }
  throw new Error(
    `Địa chỉ ${input.role} "${enteredAdmin}" cho hai kết quả tuyến SPX khác nhau ("${a.route.ward}, ${a.route.province}" và "${b.route.ward}, ${b.route.province}"). App đã chặn đẩy để tránh sai tuyến; bổ sung số nhà/đường hoặc nhập địa chỉ mới 2 cấp.`
  );
}

async function resolveAndBuildPayload(
  cookie: string,
  input: SpxCreateInput,
  sender: SpxSenderInfo,
  pickupTime?: number,
  mode: "fee" | "create" = "create"
): Promise<{ payload: any; fallbackPayload?: any }> {
  const senderInput = normalizeSpxAddressInput({
    state: sender.state,
    city: sender.city,
    district: sender.district,
    detail: sender.detailAddress,
  });
  const deliverInput = normalizeSpxAddressInput({
    state: input.deliverState,
    city: input.deliverCity,
    district: input.deliverDistrict,
    detail: input.deliverDetail,
    originalAddress: input.deliverOriginalAddress,
  });
  const [senderConverted, deliverConverted] = await Promise.all([
    convertAddressForSpx(cookie, {
      ...senderInput,
      contactName: sender.name,
      contactPhone: sender.phone,
      role: "lấy hàng",
    }),
    convertAddressForSpx(cookie, {
      ...deliverInput,
      contactName: input.customerName,
      contactPhone: input.customerPhone,
      role: "nhận hàng",
    }),
  ]);

  const displayFor = (
    normalized: NormalizedSpxAddressInput,
    converted: ConvertedForSpx
  ): SpxDisplayAddress =>
    converted.converted
      ? normalized.displayAddress
      : {
          state: converted.province,
          city: converted.ward,
          detailAddress: normalized.originalAddress,
          addressVersion: 2,
        };

  // Exact converted routes no longer fuzzy-search a synthetic address
  // and assert it against itself. Location IDs + exact address-book
  // matching prove the route; phone/detail come from the order/config.
  const [senderResolved, deliverResolved] = await Promise.all([
    spxWebResolveRouteAddress(cookie, {
      route: senderConverted,
      displayAddress: displayFor(senderInput, senderConverted),
      phone: sender.phone,
      contactName: sender.name,
      type: 1,
      // A fee quote must not silently change the shop's default pickup
      // address. Creating a real waybill may set the configured sender.
      isDefault: mode === "create",
      addressUncertainTag: senderConverted.addressUncertainTag,
    }),
    spxWebResolveRouteAddress(cookie, {
      route: deliverConverted,
      displayAddress: displayFor(deliverInput, deliverConverted),
      phone: input.customerPhone,
      contactName: input.customerName,
      type: 2,
      isDefault: false,
      addressUncertainTag: deliverConverted.addressUncertainTag,
    }),
  ]);
  const payload = buildWebCreatePayload(input, sender, pickupTime, {
    sender: senderResolved,
    deliver: deliverResolved,
  });
  return {
    payload,
    fallbackPayload:
      senderConverted.converted || deliverConverted.converted
        ? buildSpxDeliverFallbackPayload(payload, deliverConverted, senderConverted)
        : undefined,
  };
}

// Kiểm tra + lấy khối phí CÓ ÁP MÃ GIẢM (nếu có mã khả dụng cho đơn này).
// Luồng: list_voucher → gắn mã vào payload check → check. Mã lỗi/hết hạn
// (20402) hoặc check không trừ tiền thì rơi về check không mã — phí tính
// phí vẫn trả về, không throw vì mã giảm.
async function checkOrderWithVoucher(
  cookie: string,
  payload: any,
  fallbackPayload?: any
): Promise<{ fee: any; voucher: SpxVoucher | null; payload: any }> {
  const attempt = async (
    currentPayload: any
  ): Promise<{ fee: any; voucher: SpxVoucher | null; payload: any }> => {
    let voucher: SpxVoucher | null = null;
    try {
      const list = await spxWebListAvailableVouchers(
        cookie,
        buildVoucherOrderInfo(currentPayload)
      );
      voucher = pickBestSpxVoucher(list);
    } catch {
      voucher = null;
    }
    const withVoucher = voucher
      ? {
          ...currentPayload,
          voucher_code: voucher.voucherCode,
          account_voucher_id: voucher.accountVoucherId,
        }
      : currentPayload;
    let fee: any;
    try {
      fee = await spxWebCheckOrder(cookie, withVoucher);
    } catch (e) {
      if (voucher && isVoucherError(e)) {
        console.warn("[SPX voucher] check có mã lỗi, thử lại không mã:", (e as any)?.message || e);
        voucher = null;
        fee = await spxWebCheckOrder(cookie, currentPayload);
      } else {
        throw e;
      }
    }
    if (voucher && !feeHasVoucherDiscount(fee)) {
      console.warn("[SPX voucher] check không trừ tiền dù đã gửi mã, bỏ mã khỏi payload tạo.");
      voucher = null;
    }
    if (voucher) {
      try {
        const orderInfo = buildVoucherOrderInfo(currentPayload);
        voucher.instanceId = await spxWebCheckVoucher(cookie, voucher, orderInfo);
      } catch (e) {
        if (isSpxLegacyAddressFallbackError(e)) throw e;
        console.warn("[SPX voucher] check_voucher lỗi, bỏ mã:", (e as any)?.message || e);
        voucher = null;
        fee = await spxWebCheckOrder(cookie, currentPayload);
      }
    }
    return { fee, voucher, payload: currentPayload };
  };

  try {
    return await attempt(payload);
  } catch (e) {
    if (fallbackPayload && isSpxLegacyAddressFallbackError(e)) {
      console.warn(
        "[SPX] Địa chỉ cũ bị từ chối ở batch_check (120023), thử lại với trường tỉnh/xã mới và giữ chi tiết cũ."
      );
      return attempt(fallbackPayload);
    }
    throw e;
  }
}

// Ước tính phí cho 1 đơn (nút "Phí SPX ước tính" trong modal chi tiết đơn).
// Chạy đúng luồng check có mã giảm như khi tạo đơn thật, nhưng KHÔNG tạo.
export async function spxCookieCheckFee(
  input: SpxCreateInput,
  sender: SpxSenderInfo,
  pickupTime?: number
): Promise<SpxCookieFeeResult> {
  const cfg = getSpxCookieConfig();
  if (!cfg) throw new SpxCookieNotConfiguredError();
  const cookie = cfg.cookie;
  const resolved = await resolveAndBuildPayload(cookie, input, sender, pickupTime, "fee");
  const { fee, voucher } = await checkOrderWithVoucher(
    cookie,
    resolved.payload,
    resolved.fallbackPayload
  );
  return {
    fee,
    voucherCode: voucher?.voucherCode,
    voucherDiscount: voucher
      ? Number(fee?.shipping_fee_voucher) || Number(fee?.estimated_total_discount) || voucher.shippingFeeVoucher
      : 0,
    allowMutualCheck: input.allowMutualCheck !== false,
    mutualCheckFee: extractSpxMutualCheckFee(fee),
    allowPartialDelivery: effectiveSpxPartialDelivery(
      input.allowPartialDelivery,
      input.items
    ),
    partialDeliveryFee: extractSpxPartialDeliveryFee(fee),
  };
}

// Tạo đơn qua portal (v1 — endpoint trang tao don 1 don cua portal dung).
// Luồng đầy đủ như portal (xác minh 03/12/2026):
//  1) Phân giải địa chỉ người gửi + người nhận qua portal (fuzzy_search
//     + getLocationId + lưu/tìm trong sổ địa chỉ) để có address_id +
//     location_id — thiếu là create/check trả 2002 "parse param failed".
//  2) Hỏi list_voucher + gọi batch_check_order CÓ MÃ GIẢM để lấy khối phí
//     (esf_info, ...) — phí trả về đã trừ mã (vd 11000 thay vì 15000) —
//     rồi gọi check_voucher lấy voucher_instance_id (create bắt buộc gửi
//     kèm, thiếu là SPX báo "voucher info invalid"). Mã lỗi/hết hạn thì
//     rơi về check không mã (xem checkOrderWithVoucher).
//  3) Gộp khối phí vào payload rồi POST
//     /shipment/order/logistic/order/batch_create_order, body {list:[order]},
//     header X-Nonce-Token. Trả data.list[0] = {order_sn, spx_tn, ...}.
//     Nếu create báo lỗi mã giảm (20402) thì tạo lại 1 lần không mã.
// ĐÃ KIỂM CHỨNG LIVE 03/12/2026 bằng body thật bắt từ portal (retcode 0).
export type SpxCreateStep = "resolve-address" | "check-fee" | "create" | "verify";

/**
 * batch_create_order answers with envelope retcode 0 even when the single
 * order inside was rejected: the rejection then lives in
 * data.fail_list[0] ({retcode, message}) while data.list is empty.
 * Reading only data.list[0] turned that definite rejection into an
 * "uncertain outcome" (order 0132, 17/12/2026): the real SPX reason was
 * lost, the voucher/legacy-address fallbacks keyed on the entry retcode
 * never ran, and the order stayed blocked for reconciliation although
 * SPX had created nothing. Parse every documented shape explicitly.
 */
export function parseSpxCreateResponse(data: any): {
  created: any | null;
  failure: { retcode: number; message: string; source?: string } | null;
  responseKeys: string[];
} {
  const responseKeys =
    data && typeof data === "object" ? Object.keys(data) : [];
  // SPX also answers a definite create rejection as abnormal_list
  // (order 0132 retry 17/12/2026, partial delivery on: envelope
  // retcode 0, data = {abnormal_list, ctime, merchant_type_name,
  // account_id}, no tracking number, and the SPX order list held no
  // waybill for the customer). Reading only fail_list turned that
  // into "uncertain" again and lost SPX's reason. Every per-order
  // rejection list shape is a definite rejection: SPX created
  // nothing, so the claim is released and the exact reason is
  // journaled instead of blocking the order for reconciliation.
  const failLists: Array<{ source: string; rows: any[] }> = [
    "fail_list",
    "abnormal_list",
    "error_list",
    "failed_list",
  ].map((source) => ({
    source,
    rows: Array.isArray(data?.[source]) ? data[source] : [],
  }));
  const failList = failLists.flatMap(({ source, rows }) =>
    rows.map((row: any) => ({ row, source }))
  );
  const successList = Array.isArray(data?.success_list)
    ? data.success_list
    : [];
  const list = Array.isArray(data?.list) ? data.list : [];
  const candidates = [...successList, ...list, data?.order, data].filter(
    (row) => row && typeof row === "object"
  );
  const created =
    candidates.find((row) => row.spx_tn || row.tracking_no || row.order_sn) ||
    null;
  if (created) return { created, failure: null, responseKeys };
  const failEntry =
    failList.find(({ row }: any) => row && typeof row === "object") || null;
  const failRow =
    failEntry?.row ||
    candidates.find(
      (row) => Number.isFinite(Number(row.retcode)) && Number(row.retcode) !== 0
    ) ||
    null;
  if (failRow) {
    const retcode = Number(
      failRow.retcode ?? failRow.ret_code ?? failRow.code
    );
    const reason =
      failRow.message ||
      failRow.detail ||
      failRow.msg ||
      failRow.reason ||
      failRow.abnormal_reason ||
      failRow.error_message ||
      "";
    // Sanitized diagnostic summary (reason/code/type fields only, no
    // phone/address) so the journal keeps SPX's exact abnormal reason
    // even when the entry carries no message field.
    const summary = Object.entries(failRow)
      .filter(
        ([k, v]) =>
          /retcode|ret_code|code|reason|message|msg|type|status|abnormal/i.test(k) &&
          (typeof v === "string" || typeof v === "number")
      )
      .map(([k, v]) => `${k}=${String(v).slice(0, 120)}`)
      .join(", ");
    const source = failEntry?.source;
    return {
      created: null,
      failure: {
        retcode: Number.isFinite(retcode) ? retcode : 0,
        message:
          reason ||
          (source === "abnormal_list"
            ? `SPX xếp đơn vào danh sách bất thường (abnormal_list) và không tạo vận đơn${summary ? `: ${summary}` : ""}.`
            : `Portal SPX từ chối tạo vận đơn (retcode ${retcode})${summary ? `: ${summary}` : ""}.`),
        ...(source ? { source } : {}),
      },
      responseKeys,
    };
  }
  return { created: null, failure: null, responseKeys };
}

export function uniqueSpxCustomerReference(orderCode: string): string {
  const base = String(orderCode || "order").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 16) || "order";
  return `${base}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export async function spxCookieCreateOrder(
  input: SpxCreateInput,
  sender: SpxSenderInfo,
  pickupTime?: number,
  onStep?: (step: SpxCreateStep, durationMs: number) => void
): Promise<SpxCookieCreateResult> {
  const cfg = getSpxCookieConfig();
  if (!cfg) throw new SpxCookieNotConfiguredError();
  const cookie = cfg.cookie;
  const step = async <T>(name: SpxCreateStep, fn: () => Promise<T>): Promise<T> => {
    const t0 = Date.now();
    try {
      const out = await fn();
      onStep?.(name, Date.now() - t0);
      return out;
    } catch (e: any) {
      onStep?.(name, Date.now() - t0);
      if (e && typeof e === "object" && !e.spxStep) e.spxStep = name;
      throw e;
    }
  };
  // 1) Phân giải địa chỉ (dạng text thô như portal dán vào form).
  const resolved = await step("resolve-address", () =>
    resolveAndBuildPayload(cookie, input, sender, pickupTime, "create")
  );
  // 2) Kiểm tra + lấy khối phí CÓ MÃ GIẢM (bắt buộc — thiếu là create 2002).
  const { fee, voucher, payload } = await step("check-fee", () =>
    checkOrderWithVoucher(cookie, resolved.payload, resolved.fallbackPayload)
  );
  const withVoucher = voucher
    ? { ...payload, voucher_code: voucher.voucherCode, account_voucher_id: voucher.accountVoucherId }
    : payload;
  const fullPayload = mergeSpxFeeIntoPayload(withVoucher, fee);
  // Gắn đủ bộ 3 thông tin mã giảm vào payload tạo (merge chỉ copy
  // voucher_code/account_voucher_id từ khối phí; voucher_instance_id
  // lấy từ check_voucher, khối phí không có trường này).
  if (voucher) {
    fullPayload.voucher_code = voucher.voucherCode;
    fullPayload.account_voucher_id = voucher.accountVoucherId;
    if (voucher.instanceId) fullPayload.voucher_instance_id = voucher.instanceId;
  }
  // 3) Tạo đơn.
  const createOnce = async (p: any) => {
    const t0 = Date.now();
    try {
      return await createOnceInner(p);
    } catch (e: any) {
      if (e && typeof e === "object" && !e.spxStep) e.spxStep = "create";
      throw e;
    } finally {
      onStep?.("create", Date.now() - t0);
    }
  };
  const createOnceInner = async (p: any) => {
    // SPX reserves customer_tracking_no even when the order lands in
    // abnormal_list (retcode 2635 "customer reference no. has been used
    // already", order 0132 17/12/2026). Sending the fixed order code
    // therefore poisons every retry after the first rejection. Portal
    // sends "" here; we send a unique reference per submission so a
    // definite rejection can be retried, while reconciliation still
    // matches the order-code prefix. Fee checks keep "" so quoting a
    // fee never reserves a reference.
    const submitPayload = {
      ...p,
      parcel_info: {
        ...p.parcel_info,
        customer_tracking_no: uniqueSpxCustomerReference(input.orderCode),
      },
    };
    const nonce = await getNonceToken(cookie);
    const data = await spxWebFetch(getSpxWebEndpoint("create"), {
      method: "POST",
      body: { list: [submitPayload] },
      cookie,
      nonce,
      mutating: true,
      timeoutMs: 30000,
    });
    return parseSpxCreateResponse(data);
  };
  let createResult = await createOnce(fullPayload);
  let created = createResult.created;
  let usedVoucher = voucher;
  let finalFee = fee;
  let finalPayload = payload;
  const entryRetcode = () =>
    Number(createResult.failure?.retcode ?? created?.retcode);
  const hasTracking = () => Boolean(created?.spx_tn || created?.tracking_no);
  // Retry without voucher only on SPX's definite 20402 rejection with
  // no tracking/order_sn. A message merely mentioning "voucher" is not
  // proof the shipment was not created.
  if (usedVoucher && !hasTracking() && !created?.order_sn && entryRetcode() === 20402) {
    console.warn("[SPX voucher] tạo có mã bị SPX từ chối chắc chắn 20402, tạo lại không mã.");
    usedVoucher = null;
    finalFee = await spxWebCheckOrder(cookie, finalPayload);
    createResult = await createOnce(mergeSpxFeeIntoPayload(finalPayload, finalFee));
    created = createResult.created;
  }
  // Legacy routing fields can pass batch_check but be rejected at
  // create with definite 120023/2501. Fall back once to new routing
  // fields (detail unchanged) only when no tracking/order_sn exists.
  if (
    !hasTracking() &&
    !created?.order_sn &&
    resolved.fallbackPayload &&
    finalPayload !== resolved.fallbackPayload &&
    (entryRetcode() === 120023 || entryRetcode() === 2501)
  ) {
    const checkedFallback = await checkOrderWithVoucher(
      cookie,
      resolved.fallbackPayload
    );
    finalPayload = checkedFallback.payload;
    finalFee = checkedFallback.fee;
    usedVoucher = checkedFallback.voucher;
    const fallbackWithVoucher = usedVoucher
      ? {
          ...finalPayload,
          voucher_code: usedVoucher.voucherCode,
          account_voucher_id: usedVoucher.accountVoucherId,
        }
      : finalPayload;
    const fallbackFull = mergeSpxFeeIntoPayload(fallbackWithVoucher, finalFee);
    if (usedVoucher) {
      fallbackFull.voucher_code = usedVoucher.voucherCode;
      fallbackFull.account_voucher_id = usedVoucher.accountVoucherId;
      if (usedVoucher.instanceId) fallbackFull.voucher_instance_id = usedVoucher.instanceId;
    }
    createResult = await createOnce(fallbackFull);
    created = createResult.created;
    if (usedVoucher && !hasTracking() && !created?.order_sn && entryRetcode() === 20402) {
      usedVoucher = null;
      finalFee = await spxWebCheckOrder(cookie, finalPayload);
      createResult = await createOnce(mergeSpxFeeIntoPayload(finalPayload, finalFee));
      created = createResult.created;
    }
  }
  const trackingNo = created?.spx_tn || created?.tracking_no || "";
  const orderSn = created?.order_sn || "";
  if (!trackingNo) {
    const entryCode = entryRetcode();
    if (createResult.failure || (Number.isFinite(entryCode) && entryCode !== 0)) {
      // Definite per-order rejection (fail_list): SPX created nothing,
      // so the claim can be released and the exact reason is journaled.
      throw new SpxWebCheckError(
        Number.isFinite(entryCode) ? entryCode : 0,
        createResult.failure?.message ||
          created?.message ||
          created?.detail ||
          `Portal SPX từ chối tạo vận đơn (retcode ${entryCode}).`
      );
    }
    throw new SpxUncertainOutcomeError(
      `Portal SPX không trả về mã vận đơn và cũng không báo lỗi rõ ràng (trường phản hồi: ${createResult.responseKeys.join(", ") || "rỗng"}) nên chưa rõ vận đơn đã được tạo hay chưa. Kiểm tra danh sách đơn trên SPX trước khi tạo lại.`
    );
  }
  // Best-effort read-back verification. A mismatch is reported while
  // keeping the real tracking number; never auto-cancel/recreate.
  let verifyMismatch: string | undefined;
  try {
    const tracked = await spxCookieTrackOrder(String(trackingNo));
    const raw = tracked.raw || {};
    const containers = [raw, raw.order_info, raw.deliver_info, raw.fulfillment_info, created].filter(Boolean);
    const pick = (...keys: string[]) => {
      for (const c of containers) {
        for (const k of keys) if (c?.[k] !== undefined && c?.[k] !== "") return c[k];
      }
      return undefined;
    };
    const warnings: string[] = [];
    const readPhone = pick("deliver_phone", "contact_phone", "phone");
    if (readPhone && last9Digits(String(readPhone)) !== last9Digits(input.customerPhone)) {
      warnings.push("số điện thoại người nhận SPX lưu khác đơn");
    }
    const readCod = pick("cod_amount");
    const expectedCod = Number(input.codAmount || 0) > 0 ? Math.round(input.codAmount) : 0;
    if (readCod !== undefined && Number(readCod) !== expectedCod) {
      warnings.push(`COD SPX lưu ${Number(readCod).toLocaleString("vi-VN")}đ khác COD đơn ${expectedCod.toLocaleString("vi-VN")}đ`);
    }
    const readMutual = pick("allow_mutual_check");
    const expectedMutual = input.allowMutualCheck === false ? 0 : 1;
    if (readMutual !== undefined && Number(readMutual) !== expectedMutual) {
      warnings.push("trạng thái Đồng kiểm SPX lưu khác lựa chọn trên đơn");
    }
    const readPartial = pick("allow_partial_delivery");
    const expectedPartial = effectiveSpxPartialDelivery(
      input.allowPartialDelivery,
      input.items
    )
      ? 1
      : 0;
    if (readPartial !== undefined && Number(readPartial) !== expectedPartial) {
      warnings.push("trạng thái Giao một phần SPX lưu khác lựa chọn trên đơn");
    }
    const readState = pick("deliver_state");
    const readCity = pick("deliver_city");
    if (
      (readState && !sameAddressUnitName(String(readState), finalPayload.deliver_info.deliver_state)) ||
      (readCity && !sameAddressUnitName(String(readCity), finalPayload.deliver_info.deliver_city))
    ) {
      warnings.push("tỉnh/xã định tuyến SPX lưu khác payload đã gửi");
    }
    if (warnings.length) {
      verifyMismatch = `Đã tạo vận đơn ${trackingNo} nhưng đọc lại SPX thấy lệch: ${warnings.join("; ")}. Không tự hủy/tạo lại; kiểm tra vận đơn trên SPX.`;
    }
  } catch {
    verifyMismatch = `Đã tạo vận đơn ${trackingNo} nhưng chưa đọc lại được từ SPX để đối chiếu COD/Đồng kiểm/tuyến. Kiểm tra lại vận đơn trên SPX.`;
  }
  const feeValue =
    created?.estimated_shipping_fee ?? created?.total_shipping_fee ?? created?.basic_shipping_fee;
  return {
    trackingNo,
    orderSn: orderSn || undefined,
    fee: feeValue,
    // Phi goc TRUOC giam lay tu khoi phi check (entry tra ve khi tao
    // khong co basic_shipping_fee o cap ngoai — lay o day se nham 11000).
    basicFee: fee?.basic_shipping_fee ?? feeValue,
    voucherCode: usedVoucher?.voucherCode,
    voucherDiscount: usedVoucher
      ? Number(fee?.shipping_fee_voucher) || Number(fee?.estimated_total_discount) || usedVoucher.shippingFeeVoucher
      : 0,
    trackingLink: created?.tracking_link || created?.trackingLink || "",
    allowMutualCheck: input.allowMutualCheck !== false,
    mutualCheckFee:
      extractSpxMutualCheckFee(finalFee) ?? extractSpxMutualCheckFee(created),
    allowPartialDelivery: effectiveSpxPartialDelivery(
      input.allowPartialDelivery,
      input.items
    ),
    partialDeliveryFee:
      extractSpxPartialDeliveryFee(finalFee) ??
      extractSpxPartialDeliveryFee(created),
    verifyMismatch,
    raw: created,
  };
}

// ---------- Tra cứu hành trình ----------
// GET /shipment/order/logistic/order/get_order_info?spx_tn=...&language_code=vi
// — ĐÃ KIỂM CHỨNG LIVE bằng mã thật của shop (retcode 0, 14 mốc hành trình).
// Response data là object đơn đầy đủ: order_info (order_sn, spx_tn, sls_tn,
// tracking_code vd "F510", tracking_code_group/subgroup + tên), sls_tracking_info
// .records[] (milestone_code, milestone_name, tracking_code, tracking_name,
// actual_time unix), tracking_info (pickup/delivered/returned/canceled_time,
// reason_code, tracking_url).
export interface SpxCookieTrackEvent {
  time?: string;
  timeUnix?: number;
  status?: string;
  description?: string;
  code?: string;
  location?: string;
}

export interface SpxCookieTrackResult {
  orderStatus?: number;
  statusText?: string;
  trackingCode?: string;
  trackingCodeGroup?: number;
  trackingCodeGroupName?: string;
  trackingCodeSubgroupName?: string;
  orderSn?: string;
  spxTn?: string;
  slsTn?: string;
  trackingUrl?: string;
  deliveredTime?: number;
  pickupTime?: number;
  canceledTime?: number;
  returnedTime?: number;
  reasonCode?: number;
  // Giao một phần + COD SPX đang lưu (get_order_info fulfillment_info:
  // allow_partial_delivery, cod_amount, origin_cod_amount; order_info:
  // estimated_/actual_partial_delivery_service_fee) — kiểm chứng live
  // 15/12/2026. Portal thuong tra origin_cod_amount=0 ke ca khi chua
  // giao, nen chi COD giam so voi COD goc hop le (>0) kem moc giao mot
  // phan + phan con lai dang hoan moi la bang chung Hoan 1 phan.
  allowPartialDelivery?: boolean;
  codAmount?: number;
  originCodAmount?: number;
  partialDeliveryFee?: number;
  events?: SpxCookieTrackEvent[];
  raw: any;
}

function mapSpxTrackData(data: any): SpxCookieTrackResult {
  const info = data || {};
  const oi = info.order_info || {};
  const sti = info.sls_tracking_info || {};
  const ti = info.tracking_info || {};
  const records = Array.isArray(sti.records) ? sti.records : [];
  const groupName = oi.tracking_code_group_name || "";
  const subName = oi.tracking_code_subgroup_name || "";
  const latest = records[0];
  return {
    // KHÔNG map tracking_code_group (portal) sang mã trạng thái số của API
    // chính thức — hai bảng mã khác nhau, map bừa sẽ sai trạng thái đơn.
    statusText:
      [groupName, subName].filter(Boolean).join(" — ") ||
      latest?.tracking_name ||
      undefined,
    trackingCode: oi.tracking_code || undefined,
    trackingCodeGroup: typeof oi.tracking_code_group === "number" ? oi.tracking_code_group : undefined,
    trackingCodeGroupName: groupName || undefined,
    trackingCodeSubgroupName: subName || undefined,
    orderSn: oi.order_sn || undefined,
    spxTn: oi.spx_tn || undefined,
    slsTn: oi.sls_tn || undefined,
    trackingUrl: ti.tracking_url || undefined,
    deliveredTime: ti.delivered_time || undefined,
    pickupTime: ti.pickup_time || undefined,
    canceledTime: ti.canceled_time || undefined,
    returnedTime: ti.returned_time || undefined,
    reasonCode: typeof ti.reason_code === "number" ? ti.reason_code : undefined,
    allowPartialDelivery:
      info.fulfillment_info?.allow_partial_delivery === undefined
        ? undefined
        : Number(info.fulfillment_info.allow_partial_delivery) === 1,
    codAmount:
      info.fulfillment_info?.cod_amount === undefined
        ? undefined
        : Number(info.fulfillment_info.cod_amount),
    originCodAmount:
      info.fulfillment_info?.origin_cod_amount === undefined
        ? undefined
        : Number(info.fulfillment_info.origin_cod_amount),
    partialDeliveryFee: extractSpxPartialDeliveryFee(oi),
    events: records.map((e: any) => ({
      time: e.actual_time ? new Date(e.actual_time * 1000).toISOString() : undefined,
      timeUnix: e.actual_time || undefined,
      status: e.tracking_name || e.milestone_name || undefined,
      description: e.milestone_name || e.description || undefined,
      code: e.tracking_code || undefined,
      location: e.current_location || undefined,
    })),
    raw: data,
  };
}

async function fetchSpxTrackData(cookie: string, trackingNo: string): Promise<any> {
  const url =
    `${getSpxWebEndpoint("track")}` +
    `?spx_tn=${encodeURIComponent(trackingNo)}&language_code=vi`;
  return spxWebFetch(url, { method: "GET", cookie });
}

export async function spxCookieTrackOrder(
  trackingNo: string,
  options?: { verifyNotFound?: boolean }
): Promise<SpxCookieTrackResult> {
  const cfg = getSpxCookieConfig();
  if (!cfg) throw new SpxCookieNotConfiguredError();
  try {
    return mapSpxTrackData(await fetchSpxTrackData(cfg.cookie, trackingNo));
  } catch (err) {
    if (!(err instanceof SpxCookieNotFoundError)) throw err;
  }

  // SPX doi khi tra 1000 nhat thoi du ma van don van nam trong danh sach
  // don cua shop. Tra lai mot lan sau khoang nghi ngan truoc khi ket luan.
  await new Promise((resolve) => setTimeout(resolve, 600));
  try {
    return mapSpxTrackData(await fetchSpxTrackData(cfg.cookie, trackingNo));
  } catch (err) {
    if (!(err instanceof SpxCookieNotFoundError) || !options?.verifyNotFound) {
      throw err;
    }
  }

  // Doi chieu danh sach don gan nhat cua dung phien shop: neu ma co trong
  // danh sach thi dung trang thai/moc moi nhat o do, khong bao sai la khong
  // tim thay. Neu phien het han, loi het han se duoc nem ra tu day.
  const listData = await spxWebFetch(getSpxWebEndpoint("list"), {
    method: "POST",
    body: { offset: 0, page_size: 100, date_range_list: [] },
    cookie: cfg.cookie,
  });
  const list = Array.isArray(listData?.list) ? listData.list : [];
  const item = list.find((it: any) => it?.order_info?.spx_tn === trackingNo);
  if (!item) throw new SpxCookieNotFoundError();

  const oi = item.order_info || {};
  const ti = item.tracking_info || {};
  const statusText =
    [oi.tracking_code_group_name, oi.tracking_code_subgroup_name]
      .filter(Boolean)
      .join(" — ") || undefined;
  const latestTime =
    Number(ti.latest_track_actual_time) ||
    Number(ti.delivered_time) ||
    Number(ti.returned_time) ||
    Number(ti.pickup_time) ||
    Number(oi.mtime) ||
    0;
  return {
    statusText,
    trackingCode: oi.tracking_code || undefined,
    trackingCodeGroup:
      typeof oi.tracking_code_group === "number" ? oi.tracking_code_group : undefined,
    trackingCodeGroupName: oi.tracking_code_group_name || undefined,
    trackingCodeSubgroupName: oi.tracking_code_subgroup_name || undefined,
    orderSn: oi.order_sn || undefined,
    spxTn: oi.spx_tn || trackingNo,
    slsTn: oi.sls_tn || undefined,
    trackingUrl: ti.tracking_url || undefined,
    deliveredTime: Number(ti.delivered_time) || undefined,
    pickupTime: Number(ti.pickup_time) || undefined,
    canceledTime: Number(ti.canceled_time) || undefined,
    returnedTime: Number(ti.returned_time) || undefined,
    reasonCode: typeof ti.reason_code === "number" ? ti.reason_code : undefined,
    events:
      statusText && latestTime
        ? [
            {
              time: new Date(latestTime * 1000).toISOString(),
              timeUnix: latestTime,
              status: statusText,
              description: statusText,
              code: oi.tracking_code || undefined,
            },
          ]
        : [],
    raw: item,
  };
}

// ---------- Mã phân loại (SORT_CODE) cho nhãn vận đơn ----------
// get_order_info KHÔNG bao giờ trả sort_code_info (đã kiểm chứng 03/12/2026:
// cả đơn mới tạo lẫn đơn đã giao đều null) — chỉ list_all_order mới có
// (sort_code_info.r_first_sort_code). Hàm này tra 1 lần qua list (100 đơn
// gần nhất), lỗi thì trả "" (nhãn để trống ô SORT_CODE).
export async function spxCookieGetSortCode(trackingNo: string): Promise<string> {
  const cfg = getSpxCookieConfig();
  if (!cfg) return "";
  try {
    const data = await spxWebFetch(getSpxWebEndpoint("list"), {
      method: "POST",
      body: { offset: 0, page_size: 100, date_range_list: [] },
      cookie: cfg.cookie,
    });
    const list = Array.isArray((data as any)?.list) ? (data as any).list : [];
    for (const it of list) {
      if (it?.order_info?.spx_tn === trackingNo) {
        const sci = it?.sort_code_info || {};
        return sci.r_first_sort_code || sci.r_third_sort_code || "";
      }
    }
    return "";
  } catch {
    return "";
  }
}

// Danh sach don gan nhat cua shop (list_all_order) — interface toi thieu
// cho route doi chieu sau mot lan tao van don ket qua chua ro, tranh tao
// trung. Tra nguyen mang item cua portal; route tu khop va khong tra raw
// ve frontend.
export async function spxCookieListRecentOrders(limit = 100, offset = 0): Promise<any[]> {
  const cfg = getSpxCookieConfig();
  if (!cfg) throw new SpxCookieNotConfiguredError();
  const data = await spxWebFetch(getSpxWebEndpoint("list"), {
    method: "POST",
    body: { offset: Math.max(0, offset), page_size: Math.min(Math.max(limit, 1), 100), date_range_list: [] },
    cookie: cfg.cookie,
  });
  return Array.isArray((data as any)?.list) ? (data as any).list : [];
}

// ---------- Hủy đơn ----------
// POST /shipment/order/logistic/order/batch_cancel_order, body {list:[order_sn]}
// — list là mảng CHUỖI order_sn (đã xác minh trong JS bundle: portal gọi
// batchCancelOrder([order_sn])). Trả data = {fail_list:[{order_sn}], list:[...]}.
// Hàm này nhận mã vận đơn (spx_tn) rồi tự tra order_sn qua get_order_info;
// nếu gọi với order_sn sẵn thì dùng luôn. Phân biệt: mã vận đơn bắt đầu
// bằng "SPX" (vd SPXVN06916659868C), order_sn bắt đầu bằng "VN" (vd
// VN260025370164962H). SỬA 03/12/2026: tiền tố cũ "SPX-" SAI (mã vận đơn
// thật không có gạch ngang) nên hủy bằng mã vận đơn bị trả 20005
// "order sn invalid" — đã đổi thành "SPX".
/**
 * Chỉ coi hủy thành công khi response có bản ghi khớp đúng vận đơn
 * (order_sn hoặc mã vận đơn). fail_list chứa vận đơn này là lỗi chắc
 * chắn; thiếu cả hai là kết quả chưa rõ, không báo thành công.
 */
export function assertSpxCancelConfirmed(
  data: any,
  orderSn: string,
  trackingNo?: string
): any[] {
  const matches = (row: any) =>
    Boolean(row) &&
    (String(row?.order_sn || "") === orderSn ||
      (trackingNo !== undefined &&
        (String(row?.spx_tn || "") === trackingNo ||
          String(row?.tracking_no || "") === trackingNo)));
  const failList = Array.isArray(data?.fail_list) ? data.fail_list : [];
  const failedRow = failList.find(matches);
  if (failedRow) {
    throw new SpxWebError(
      Number(failedRow?.retcode) || 0,
      failedRow?.message || "SPX báo hủy vận đơn thất bại. Mã vận đơn vẫn còn hiệu lực."
    );
  }
  const succeeded = (Array.isArray(data?.list) ? data.list : []).filter(matches);
  if (succeeded.length === 0) {
    throw new SpxUncertainOutcomeError(
      "SPX không trả về bản ghi xác nhận hủy cho vận đơn này nên chưa rõ đã hủy hay chưa. Kiểm tra lại trên SPX trước khi thử lại."
    );
  }
  return succeeded;
}

export async function spxCookieCancelOrder(
  trackingNoOrOrderSn: string,
  _reason = 2
): Promise<{ failed: string[]; succeeded: any[]; raw: any }> {
  const cfg = getSpxCookieConfig();
  if (!cfg) throw new SpxCookieNotConfiguredError();
  let orderSn = trackingNoOrOrderSn;
  let trackingNo: string | undefined;
  if (trackingNoOrOrderSn.startsWith("SPX")) {
    trackingNo = trackingNoOrOrderSn;
    const info = await spxCookieTrackOrder(trackingNoOrOrderSn);
    if (!info.orderSn) {
      throw new Error(`Không tìm thấy order_sn cho mã ${trackingNoOrOrderSn} nên không hủy được.`);
    }
    orderSn = info.orderSn;
  }
  const data = await spxWebFetch(getSpxWebEndpoint("cancel"), {
    method: "POST",
    body: { list: [orderSn] },
    cookie: cfg.cookie,
    mutating: true,
  });
  const succeeded = assertSpxCancelConfirmed(data, orderSn, trackingNo);
  return { failed: [], succeeded, raw: data };
}

// Kiểm tra phiên cookie còn sống không (chỉ gọi khi người dùng bấm kiểm tra).
// POST list_all_order, page_size 1, khoảng ngày 30 ngày gần nhất — đã kiểm
// chứng live (retcode 0, total 95).
export async function spxCookieCheckSession(): Promise<{ ok: boolean; detail: string }> {
  const cfg = getSpxCookieConfig();
  if (!cfg) return { ok: false, detail: "Chưa cấu hình SPX_COOKIE." };
  try {
    const now = Math.floor(Date.now() / 1000);
    await spxWebFetch(getSpxWebEndpoint("list"), {
      method: "POST",
      body: {
        offset: 0,
        page_size: 1,
        date_range_list: [{ type: 1, start: now - 30 * 24 * 3600, end: now }],
      },
      cookie: cfg.cookie,
    });
    return { ok: true, detail: "Phiên cookie SPX còn sống (gọi danh sách đơn thành công)." };
  } catch (e: any) {
    if (e instanceof SpxCookieSessionExpiredError) return { ok: false, detail: e.message };
    return { ok: false, detail: `Không kiểm tra được phiên: ${e.message || e}` };
  }
}


/**
 * Bật/tắt Giao một phần cho vận đơn ĐÃ tạo qua portal.
 * Điều khoản SPX: chỉ sửa được khi đơn chưa phân công bưu tá lấy hàng;
 * đã bàn giao SPX (có pickup_time) thì không đổi được nữa — báo rõ thay
 * vì gửi sửa bừa. Gửi payload đầy đủ lấy từ get_order_info, chỉ đổi
 * allow_partial_delivery (+ giờ lấy hàng tương lai như portal bắt buộc
 * khi sửa), rồi ĐỌC LẠI để xác nhận SPX đã lưu đúng; không khớp thì
 * báo lỗi, không báo thành công giả.
 */
export async function spxCookieUpdatePartialDelivery(
  trackingNo: string,
  allowPartialDelivery: boolean
): Promise<{ allowPartialDelivery: boolean; partialDeliveryFee?: number }> {
  const cfg = getSpxCookieConfig();
  if (!cfg) throw new SpxCookieNotConfiguredError();
  const before = await spxCookieTrackOrder(trackingNo, { verifyNotFound: true });
  if (before.allowPartialDelivery === allowPartialDelivery) {
    return { allowPartialDelivery, partialDeliveryFee: before.partialDeliveryFee };
  }
  if (before.pickupTime || before.deliveredTime || before.returnedTime || before.canceledTime) {
    throw new Error(
      "SPX không cho đổi Giao một phần nữa: đơn đã bàn giao cho SPX (điều khoản SPX chỉ cho sửa trước khi bưu tá lấy hàng). Muốn khách nhận một phần, anh liên hệ SPX/bưu tá hoặc hủy vận đơn rồi tạo lại có chọn Giao một phần."
    );
  }
  const raw = before.raw || {};
  const orderSn = before.orderSn || raw.order_info?.order_sn;
  if (!orderSn) throw new Error("Không tìm thấy order_sn của vận đơn nên chưa sửa được trên SPX.");
  const tomorrow = Math.floor(Date.now() / 1000) + 24 * 3600;
  const fulfillment = {
    ...(raw.fulfillment_info || {}),
    allow_partial_delivery: allowPartialDelivery ? 1 : 0,
    rider_call_before_partial_delivery: 1,
    pickup_time: tomorrow,
  };
  const orderBody: any = {
    order_sn: orderSn,
    spx_tn: trackingNo,
    base_info: raw.base_info || { order_type: 1, product_id: SPX_WEB_PRODUCT_ID, create_method: 1 },
    sender_info: raw.sender_info || {},
    fulfillment_info: fulfillment,
    deliver_info: raw.deliver_info || {},
    parcel_info: raw.parcel_info || {},
    vas_info: raw.vas_info || {},
    pickup_date_id: new Date(tomorrow * 1000).toISOString().slice(0, 10),
  };
  const nonce = await getNonceToken(cfg.cookie).catch(() => undefined);
  // Thử dạng body đầy đủ; chỉ khi SPX trả lỗi parse chắc chắn (2002,
  // chưa thay đổi gì) mới thử dạng list như batch_create/batch_cancel.
  const bodies = [orderBody, { list: [orderBody] }];
  let lastError: any = null;
  for (const body of bodies) {
    try {
      const data = await spxWebFetch(getSpxWebEndpoint("update"), {
        method: "POST",
        body,
        cookie: cfg.cookie,
        nonce,
        mutating: true,
      });
      if (data?.can_update === false) {
        throw new Error(
          "SPX báo đơn này không sửa được nữa (can_update=false). Giao một phần chỉ đổi được trước khi bưu tá lấy hàng."
        );
      }
      const after = await spxCookieTrackOrder(trackingNo);
      if (after.allowPartialDelivery === allowPartialDelivery) {
        return {
          allowPartialDelivery,
          partialDeliveryFee: after.partialDeliveryFee,
        };
      }
      throw new Error(
        "SPX chưa lưu thay đổi Giao một phần khi đọc lại vận đơn. Kiểm tra trực tiếp trên spx.vn trước khi thử lại."
      );
    } catch (e: any) {
      lastError = e;
      if (e?.retcode !== 2002) throw e;
    }
  }
  throw lastError || new Error("SPX từ chối sửa Giao một phần cho vận đơn này.");
}
