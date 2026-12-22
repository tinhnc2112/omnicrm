// Ten placeholder do app tu dat khi Meta chua tra ten that. Moi dang
// placeholder deu phai duoc sua lai khi co ten that, khong chi dung
// mot chuoi co dinh (loi 22/12: webhook dat "Khach Facebook (1234)",
// dong bo chi sua "Khach Hàng Facebook" nen ten khong bao gio hoi phuc).
const PLACEHOLDER_PATTERNS = [
  /^khách hàng facebook$/i,
  /^khach hang facebook$/i,
  /^khách facebook\s*\(\d+\)$/i,
  /^khach facebook\s*\(\d+\)$/i,
  /^người dùng facebook$/i,
  /^nguoi dung facebook$/i,
  /^facebook user$/i,
  /^khách hàng$/i,
  /^khách$/i,
];

export function isPlaceholderCustomerName(name) {
  const value = String(name || "").trim();
  if (!value) return true;
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(value));
}

export function realCustomerName(...candidates) {
  for (const candidate of candidates) {
    const value = String(candidate || "").trim();
    if (value && !isPlaceholderCustomerName(value)) return value;
  }
  return null;
}

export function profileDisplayName(profile) {
  if (!profile || typeof profile !== "object") return null;
  const composed = [profile.first_name, profile.last_name]
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .join(" ");
  return realCustomerName(profile.name, composed);
}

export function customerNameFromRawConversation(raw, pageId) {
  const participants = raw?.participants?.data || [];
  const customerPart =
    participants.find((p) => p && p.id && String(p.id) !== String(pageId)) || null;
  const fromNames = (raw?.messages?.data || [])
    .filter((m) => m?.from?.id && String(m.from.id) !== String(pageId))
    .map((m) => m.from.name);
  return realCustomerName(customerPart?.name, ...fromNames);
}
