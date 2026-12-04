// Bang mau cho the Tag (thẻ hội thoại) — dung chung cho API, store va form chon mau.
// bgColor/textColor la class Tailwind that (phai viet day du de Tailwind JIT sinh CSS).
export interface TagColorOption {
  color: string; // hex luu trong DB, vd "#3b82f6"
  bgColor: string; // vd "bg-blue-100"
  textColor: string; // vd "text-blue-800"
  label: string;
}

export const TAG_COLOR_OPTIONS: TagColorOption[] = [
  { color: "#3b82f6", bgColor: "bg-blue-100", textColor: "text-blue-800", label: "Xanh dương" },
  { color: "#f59e0b", bgColor: "bg-amber-100", textColor: "text-amber-800", label: "Vàng" },
  { color: "#10b981", bgColor: "bg-emerald-100", textColor: "text-emerald-800", label: "Xanh lá" },
  { color: "#6366f1", bgColor: "bg-indigo-100", textColor: "text-indigo-800", label: "Chàm" },
  { color: "#ec4899", bgColor: "bg-pink-100", textColor: "text-pink-800", label: "Hồng" },
  { color: "#8b5cf6", bgColor: "bg-purple-100", textColor: "text-purple-800", label: "Tím" },
  { color: "#ef4444", bgColor: "bg-rose-100", textColor: "text-rose-800", label: "Đỏ" },
  { color: "#6b7280", bgColor: "bg-gray-200", textColor: "text-gray-800", label: "Xám" },
];

export function tagColorClasses(color: string): { bgColor: string; textColor: string } {
  const found = TAG_COLOR_OPTIONS.find((o) => o.color.toLowerCase() === String(color || "").toLowerCase());
  if (found) return { bgColor: found.bgColor, textColor: found.textColor };
  return { bgColor: "bg-blue-100", textColor: "text-blue-800" };
}

// Map 1 dong Tag trong DB sang dang Tag cua frontend (kem so hoi thoai dang mang the).
export function toTag(row: any, conversationCount = 0) {
  const c = tagColorClasses(row.color);
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    bgColor: c.bgColor,
    textColor: c.textColor,
    conversationCount,
  };
}
