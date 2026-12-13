// Đồng kiểm SPX (Inspection / allow_mutual_check) cho bột gia vị có seal.
//
// - BẬT (mặc định): khách được mở gói ngoài, kiểm ngoại quan/số lượng
//   trước khi nhận; KHÔNG mở seal sản phẩm, không dùng/thử.
// - TẮT: khách không được xem hàng trước khi nhận.
// - Thử hàng (Try-on / allow_try_on) là dịch vụ khác, KHÔNG áp dụng cho
//   thực phẩm/gia vị có seal: luôn gửi 0 và server từ chối nếu client cố
//   bật, thay vì lẳng lặng bỏ qua.
//
// Lựa chọn được ghi vào carrierNote của đơn bằng marker dưới đây (schema
// hiện chưa có cột riêng; ghi cùng transaction với mã vận đơn, không cần
// migration). Mapper suy ra spxMutualCheck/spxMutualCheckFee từ marker để
// giao diện hiển thị lại đúng lựa chọn đã gửi SPX.

export const SPX_MUTUAL_CHECK_DEFAULT = true;

const MARKER_RE =
  /\[SPX đồng kiểm: (BẬT|TẮT)[^\]]*\]/;

export type SpxMutualCheckChoiceParse =
  | { ok: true; value: boolean | undefined }
  | { ok: false; error: string };

/**
 * Validate lựa chọn client gửi lên. Chỉ nhận boolean thật cho
 * allowMutualCheck (hoặc allow_mutual_check); chuỗi/số bị từ chối để
 * không đoán ý client. allowTryOn/allow_try_on bật (true/1) bị từ chối
 * rõ ràng vì thử hàng không áp dụng cho gia vị có seal.
 */
export function parseSpxMutualCheckChoice(body: any): SpxMutualCheckChoiceParse {
  if (!body || typeof body !== "object") return { ok: true, value: undefined };

  for (const key of ["allowTryOn", "allow_try_on"]) {
    const v = body[key];
    if (v !== undefined && v !== false && v !== 0) {
      return {
        ok: false,
        error:
          "Thử hàng (Try-on) không áp dụng cho bột gia vị/thực phẩm có seal. Chỉ dùng Đồng kiểm: cho khách xem hàng, không cho thử.",
      };
    }
  }

  const camel = body.allowMutualCheck;
  const snake = body.allow_mutual_check;
  for (const v of [camel, snake]) {
    if (v !== undefined && typeof v !== "boolean") {
      return {
        ok: false,
        error: "Lựa chọn đồng kiểm SPX không hợp lệ (phải là bật hoặc tắt).",
      };
    }
  }
  if (camel !== undefined && snake !== undefined && camel !== snake) {
    return {
      ok: false,
      error: "Lựa chọn đồng kiểm SPX không nhất quán, vui lòng chọn lại.",
    };
  }
  return { ok: true, value: camel ?? snake };
}

/** Ưu tiên lựa chọn client đã validate, rồi lựa chọn đã ghi trên đơn, rồi mặc định. */
export function resolveSpxMutualCheck(
  choice: boolean | undefined,
  recorded: boolean | undefined,
  fallback: boolean = SPX_MUTUAL_CHECK_DEFAULT
): boolean {
  return choice ?? recorded ?? fallback;
}

/**
 * Phí đồng kiểm SPX trả về trong khối phí batch_check / kết quả tạo đơn.
 * Chỉ trả số khi SPX thực sự trả trường này (kể cả 0); không có trường
 * thì undefined để giao diện không bịa phí.
 */
export function extractSpxMutualCheckFee(source: any): number | undefined {
  if (!source || typeof source !== "object") return undefined;
  for (const key of [
    "mutual_check_service_fee",
    "mutualCheckFee",
    "mutual_check_fee",
  ]) {
    const v = source[key];
    if (v === undefined || v === null || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return undefined;
}

export function formatSpxMutualCheckMarker(
  allowMutualCheck: boolean,
  mutualCheckFee?: number
): string {
  const feePart =
    mutualCheckFee !== undefined && Number.isFinite(mutualCheckFee)
      ? `; phí đồng kiểm SPX trả về: ${Math.round(mutualCheckFee)}đ`
      : "";
  return allowMutualCheck
    ? `[SPX đồng kiểm: BẬT — cho khách xem hàng, không cho thử${feePart}]`
    : `[SPX đồng kiểm: TẮT — không cho khách xem hàng trước khi nhận${feePart}]`;
}

export function parseSpxMutualCheckMarker(
  carrierNote: string | null | undefined
): { allowMutualCheck: boolean; mutualCheckFee?: number } | undefined {
  const note = String(carrierNote || "");
  const m = note.match(MARKER_RE);
  if (!m) return undefined;
  const feeMatch = m[0].match(/phí đồng kiểm SPX trả về: (\d+)đ/);
  return {
    allowMutualCheck: m[1] === "BẬT",
    ...(feeMatch ? { mutualCheckFee: Number(feeMatch[1]) } : {}),
  };
}

/** Ghi/cập nhật marker vào carrierNote, giữ nguyên phần ghi chú còn lại. */
export function mergeSpxMutualCheckMarker(
  carrierNote: string | null | undefined,
  allowMutualCheck: boolean,
  mutualCheckFee?: number
): string {
  const base = String(carrierNote || "")
    .replace(MARKER_RE, "")
    .replace(/\s*\|\s*$/, "")
    .trim();
  const marker = formatSpxMutualCheckMarker(allowMutualCheck, mutualCheckFee);
  return base ? `${base} | ${marker}` : marker;
}

/**
 * Khi ghi chú ĐVVC bị ghi đè (vd bước PATCH sau khi tạo vận đơn trong
 * luồng đẩy hàng loạt), giữ lại marker đồng kiểm đã ghi trên đơn để
 * không mất dấu vết lựa chọn đã gửi SPX.
 */
export function preserveSpxMutualCheckMarker(
  existingNote: string | null | undefined,
  nextNote: string | null | undefined
): string {
  const next = String(nextNote || "").trim();
  if (MARKER_RE.test(next)) return next;
  const existing = String(existingNote || "").match(MARKER_RE);
  if (!existing) return next;
  return next ? `${next} | ${existing[0]}` : existing[0];
}
