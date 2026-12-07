// Chon don NEW co san de cap nhat khi len don tu hoi thoai/POS/modal.
// Quy tac (07/12/2026): chi tai su dung don dang NEW; don da day van
// chuyen/da gui/da dong thi khong cham vao, de khach dat them van tao
// don moi hop le. Uu tien dung customerId cua hoi thoai, sau do moi
// khop SDT da chuan hoa (don tu binh luan co customerId fb_phone_*).
// Trong cung nhom uu tien don trong (don tu tao chua co mon), roi don
// moi nhat. Ham thuan de kiem thu doc lap, khong doc DB.
export interface ReusableOrderCandidate {
  id: string;
  customerId?: string | null;
  customerPhone?: string | null;
  status?: string | null;
  createdAt?: string | Date | null;
  items?: unknown[] | null;
}

export function normalizePhoneKey(phone?: string | null): string {
  const digits = String(phone || "").replace(/\D/g, "").replace(/^84/, "0");
  return digits.length >= 9 ? digits.slice(-9) : digits;
}

export function chooseReusableNewOrder<T extends ReusableOrderCandidate>(
  candidates: T[],
  customerId?: string | null,
  customerPhone?: string | null
): T | null {
  const phoneKey = normalizePhoneKey(customerPhone);
  const matches = (candidates || []).filter((order) => {
    if (order.status !== "NEW") return false;
    if (customerId && order.customerId === customerId) return true;
    return !!phoneKey && normalizePhoneKey(order.customerPhone) === phoneKey;
  });

  matches.sort((a, b) => {
    const exactA = customerId && a.customerId === customerId ? 0 : 1;
    const exactB = customerId && b.customerId === customerId ? 0 : 1;
    if (exactA !== exactB) return exactA - exactB;

    const emptyA = !a.items || a.items.length === 0 ? 0 : 1;
    const emptyB = !b.items || b.items.length === 0 ? 0 : 1;
    if (emptyA !== emptyB) return emptyA - emptyB;

    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return timeB - timeA;
  });

  return matches[0] || null;
}
