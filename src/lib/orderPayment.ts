export const SYSTEM_INTERNAL_NOTES = [
  "Tự tạo khi khách gửi SĐT trong chat",
  "Tự tạo khi khách để SĐT trong bình luận bài viết — cần xác nhận tên khách",
] as const;

export type OrderCreationSource =
  | "auto_phone_chat"
  | "auto_phone_comment"
  | "facebook_comment"
  | "conversation"
  | "manual"
  | "api"
  | string;

export function creationSourceFromSystemNote(
  note: string | null | undefined
): OrderCreationSource | null {
  const value = (note || "").trim();
  if (value === SYSTEM_INTERNAL_NOTES[0]) return "auto_phone_chat";
  if (value === SYSTEM_INTERNAL_NOTES[1]) return "auto_phone_comment";
  return null;
}

export function isSystemInternalNote(note: string | null | undefined): boolean {
  return creationSourceFromSystemNote(note) !== null;
}

/**
 * Ghi chú nội bộ là của người dùng tự nhập. Hai câu hệ thống cũ chỉ
 * được coi là metadata truy vết, không hiển thị/lưu lại trong ô ghi chú.
 * Chỉ khớp chính xác mới bị loại; ghi chú thật có thêm nội dung được giữ.
 */
export function sanitizeInternalNote(
  note: string | null | undefined
): string | null {
  if (note == null) return null;
  if (isSystemInternalNote(note)) return null;
  return note;
}

export type OrderPaymentKind = "cod" | "partial" | "paid" | "overpaid";

export interface OrderPaymentSummary {
  kind: OrderPaymentKind;
  totalAmount: number;
  transferAmount: number;
  /** Số còn thu khi giao (COD còn lại). */
  remainingCodAmount: number;
  /** Số chuyển khoản vượt tổng đơn. */
  overpaidAmount: number;
  isPaid: boolean;
  label: string;
  amount: number;
}

function money(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

export function getOrderPaymentSummary(input: {
  totalAmount?: number | null;
  transferAmount?: number | null;
}): OrderPaymentSummary {
  const totalAmount = money(input.totalAmount);
  const transferAmount = money(input.transferAmount);
  const remainingCodAmount = Math.max(0, totalAmount - transferAmount);
  const overpaidAmount = Math.max(0, transferAmount - totalAmount);

  if (overpaidAmount > 0) {
    return {
      kind: "overpaid",
      totalAmount,
      transferAmount,
      remainingCodAmount: 0,
      overpaidAmount,
      isPaid: true,
      label: "Chuyển khoản thừa",
      amount: overpaidAmount,
    };
  }

  if (remainingCodAmount === 0) {
    return {
      kind: "paid",
      totalAmount,
      transferAmount,
      remainingCodAmount: 0,
      overpaidAmount: 0,
      isPaid: true,
      label: "Đã thanh toán đủ",
      amount: totalAmount,
    };
  }

  if (transferAmount > 0) {
    return {
      kind: "partial",
      totalAmount,
      transferAmount,
      remainingCodAmount,
      overpaidAmount: 0,
      isPaid: false,
      label: "Còn thu COD khi giao",
      amount: remainingCodAmount,
    };
  }

  return {
    kind: "cod",
    totalAmount,
    transferAmount,
    remainingCodAmount,
    overpaidAmount: 0,
    isPaid: false,
    label: "Thu COD khi giao",
    amount: remainingCodAmount,
  };
}
