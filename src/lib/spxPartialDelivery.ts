// Giao một phần SPX (Partial Delivery / allow_partial_delivery).
//
// Điều khoản SPX (spx.vn/vi/giao-hang-mot-phan-tn-c.html, áp dụng
// 30/06/2025) + trang dịch vụ:
// - Chỉ áp dụng khi người gửi gắn thẻ dịch vụ lúc tạo đơn; đơn cần
//   nhiều hơn một sản phẩm, SPX có quyền từ chối đơn 1 sản phẩm.
// - Khách kiểm đếm từng sản phẩm, nhận một phần hoặc toàn bộ; phần từ
//   chối được SPX đóng gói hoàn về shop. Khách không mở seal/dùng thử
//   (thử hàng là dịch vụ riêng, không dùng cho gia vị có seal).
// - Bưu tá gọi shop xác nhận số lượng/giá trị phần khách nhận; shop
//   điều chỉnh tiền thu hộ trong vòng 5 phút sau cuộc gọi. Khách trả
//   COD tương ứng phần nhận theo số shop đã điều chỉnh.
// - Sửa đăng ký dịch vụ: chỉ khi đơn chưa được phân công bưu tá lấy
//   hàng; đã bàn giao SPX thì không đổi được nữa.
// - Giai đoạn thử nghiệm SPX chưa thu phí dịch vụ (FAQ trang dịch vụ);
//   batch_check thật 15/12/2026 trả partial_delivery_service_fee = 0.
//
// Anh chốt 26/12/2026: đẩy đơn mặc định BẬT giao một phần, giống đồng
// kiểm. Anh vẫn tắt được từng đơn; vận đơn đã tạo không tự đổi dịch vụ.
// Lựa chọn ghi vào carrierNote bằng marker (cùng mẫu đồng kiểm, không
// cần migration).

export const SPX_PARTIAL_DELIVERY_DEFAULT = true;

export const SPX_PARTIAL_DELIVERY_SINGLE_ITEM_NOTE =
  "Đơn chỉ có 1 sản phẩm nên Giao một phần tự tắt; đơn vẫn đẩy bình thường.";

export const SPX_PARTIAL_DELIVERY_UNSUPPORTED_NOTE =
  "SPX không hỗ trợ Giao một phần cho đơn này nên app tự tắt dịch vụ và vẫn đẩy đơn bình thường.";

const MARKER_RE = /\[SPX giao một phần: (BẬT|TẮT)[^\]]*\]/;

export type SpxPartialDeliveryChoiceParse =
  | { ok: true; value: boolean | undefined }
  | { ok: false; error: string };

/** Chỉ nhận boolean thật; chuỗi/số bị từ chối để không đoán ý client. */
export function parseSpxPartialDeliveryChoice(
  body: any
): SpxPartialDeliveryChoiceParse {
  if (!body || typeof body !== "object") return { ok: true, value: undefined };
  const camel = body.allowPartialDelivery;
  const snake = body.allow_partial_delivery;
  for (const v of [camel, snake]) {
    if (v !== undefined && typeof v !== "boolean") {
      return {
        ok: false,
        error: "Lựa chọn giao một phần SPX không hợp lệ (phải là bật hoặc tắt).",
      };
    }
  }
  if (camel !== undefined && snake !== undefined && camel !== snake) {
    return {
      ok: false,
      error: "Lựa chọn giao một phần SPX không nhất quán, vui lòng chọn lại.",
    };
  }
  return { ok: true, value: camel ?? snake };
}

export function resolveSpxPartialDelivery(
  choice: boolean | undefined,
  recorded: boolean | undefined,
  fallback: boolean = SPX_PARTIAL_DELIVERY_DEFAULT
): boolean {
  return choice ?? recorded ?? fallback;
}

export function spxPartialDeliveryTotalQuantity(
  items: Array<{ quantity?: unknown }> | null | undefined
): number {
  return (items || []).reduce((sum, item) => {
    const quantity = Number(item?.quantity);
    return sum + (Number.isFinite(quantity) && quantity > 0 ? quantity : 0);
  }, 0);
}

/** SPX chỉ nhận giao một phần khi bưu gửi có nhiều hơn 1 sản phẩm. */
export function isSpxPartialDeliveryEligible(
  items: Array<{ quantity?: unknown }> | null | undefined
): boolean {
  return spxPartialDeliveryTotalQuantity(items) > 1;
}

export function effectiveSpxPartialDelivery(
  choice: boolean | undefined,
  items: Array<{ quantity?: unknown }> | null | undefined
): boolean {
  return choice !== false && isSpxPartialDeliveryEligible(items);
}

export type SpxPartialDeliveryResolution = {
  /** Lựa chọn anh/hệ thống muốn dùng trước khi xét điều kiện SPX. */
  requested: boolean;
  /** Giá trị thật gửi SPX sau khi xét số lượng sản phẩm. */
  value: boolean;
  eligible: boolean;
  note?: string;
};

/**
 * Resolve cho tính phí/tạo vận đơn mới. Mặc định bật, lựa chọn tắt rõ
 * ràng hoặc lựa chọn đã ghi trên đơn được giữ; đơn 1 sản phẩm tự tắt
 * kèm ghi chú thay vì để SPX từ chối cả lượt đẩy.
 */
export function resolveSpxPartialDeliveryForOrder(
  choice: boolean | undefined,
  recorded: boolean | undefined,
  items: Array<{ quantity?: unknown }> | null | undefined,
  fallback: boolean = SPX_PARTIAL_DELIVERY_DEFAULT
): SpxPartialDeliveryResolution {
  const requested = resolveSpxPartialDelivery(choice, recorded, fallback);
  const eligible = isSpxPartialDeliveryEligible(items);
  const value = requested && eligible;
  return {
    requested,
    value,
    eligible,
    ...(requested && !eligible
      ? { note: SPX_PARTIAL_DELIVERY_SINGLE_ITEM_NOTE }
      : {}),
  };
}

/**
 * Chỉ nhận diện lỗi SPX nói rõ không hỗ trợ giao một phần. Lỗi mạng/
 * kết quả chưa rõ không bao giờ được coi là từ chối chắc chắn để thử
 * lại, vì vận đơn có thể đã được tạo.
 */
export function isSpxPartialDeliveryUnsupportedError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if ((error as { uncertain?: unknown }).uncertain === true) return false;
  const message = String((error as { message?: unknown }).message || error);
  return /(allow[_ ]partial[_ ]delivery|partial[_ ]delivery|giao (?:hàng )?một phần|giao mot phan)/i.test(
    message
  ) && /(không hỗ trợ|khong ho tro|not support|unsupported|not eligible|không đủ điều kiện|khong du dieu kien|more than one product|nhiều hơn một sản phẩm|nhieu hon mot san pham|invalid|không hợp lệ|khong hop le|refus|từ chối|tu choi)/i.test(
    message
  );
}

/**
 * Phí giao một phần SPX trả về (batch_check: partial_delivery_service_fee;
 * chi tiết đơn: estimated_/actual_partial_delivery_service_fee). Chỉ trả
 * số khi SPX thực sự trả trường này; không có thì undefined.
 */
export function extractSpxPartialDeliveryFee(source: any): number | undefined {
  if (!source || typeof source !== "object") return undefined;
  for (const key of [
    "partial_delivery_service_fee",
    "actual_partial_delivery_service_fee",
    "estimated_partial_delivery_service_fee",
    "partialDeliveryFee",
  ]) {
    const v = source[key];
    if (v === undefined || v === null || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return undefined;
}

export function formatSpxPartialDeliveryMarker(
  allowPartialDelivery: boolean,
  partialDeliveryFee?: number
): string {
  const feePart =
    partialDeliveryFee !== undefined && Number.isFinite(partialDeliveryFee)
      ? `; phí giao một phần SPX trả về: ${Math.round(partialDeliveryFee)}đ`
      : "";
  return allowPartialDelivery
    ? `[SPX giao một phần: BẬT — khách nhận một phần, phần còn lại hoàn về${feePart}]`
    : `[SPX giao một phần: TẮT — khách nhận toàn bộ hoặc từ chối cả đơn${feePart}]`;
}

export function parseSpxPartialDeliveryMarker(
  carrierNote: string | null | undefined
): { allowPartialDelivery: boolean; partialDeliveryFee?: number } | undefined {
  const note = String(carrierNote || "");
  const m = note.match(MARKER_RE);
  if (!m) return undefined;
  const feeMatch = m[0].match(/phí giao một phần SPX trả về: (\d+)đ/);
  return {
    allowPartialDelivery: m[1] === "BẬT",
    ...(feeMatch ? { partialDeliveryFee: Number(feeMatch[1]) } : {}),
  };
}

export function mergeSpxPartialDeliveryMarker(
  carrierNote: string | null | undefined,
  allowPartialDelivery: boolean,
  partialDeliveryFee?: number
): string {
  const base = String(carrierNote || "")
    .replace(MARKER_RE, "")
    .replace(/\s*\|\s*$/, "")
    .trim();
  const marker = formatSpxPartialDeliveryMarker(
    allowPartialDelivery,
    partialDeliveryFee
  );
  return base ? `${base} | ${marker}` : marker;
}

export function preserveSpxPartialDeliveryMarker(
  existingNote: string | null | undefined,
  nextNote: string | null | undefined
): string {
  const next = String(nextNote || "").trim();
  if (MARKER_RE.test(next)) return next;
  const existing = String(existingNote || "").match(MARKER_RE);
  if (!existing) return next;
  return next ? `${next} | ${existing[0]}` : existing[0];
}
