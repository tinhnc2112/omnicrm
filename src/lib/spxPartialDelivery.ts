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
// Mặc định TẮT (giữ hành vi an toàn hiện tại): chỉ bật khi anh chọn rõ
// trong modal đẩy đơn / chi tiết đơn. Lựa chọn ghi vào carrierNote bằng
// marker (cùng mẫu đồng kiểm, không cần migration).

export const SPX_PARTIAL_DELIVERY_DEFAULT = false;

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
