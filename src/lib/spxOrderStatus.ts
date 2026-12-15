// Map trạng thái SPX sang trạng thái đơn trong app.
// - returned_time -> RETURNED kể cả đơn đã DELIVERED/PAID/RETURNING.
// - Chữ hành trình báo đang hoàn, chưa có returned_time -> RETURNING.
// - Không kéo lùi RETURNED/CANCELLED; RETURNING không quay về DELIVERED
//   chỉ vì delivered_time cũ vẫn còn.
export type SpxTerminalStatus = "DELIVERED" | "RETURNED";
export type SpxOrderStatus = "SHIPPED" | "DELIVERED" | "RETURNING" | "PARTIAL_RETURN" | "RETURNED";
export interface SpxStatusInfo {
  pickupTime?: number;
  deliveredTime?: number;
  returnedTime?: number;
  canceledTime?: number;
  statusText?: string;
  trackingCodeGroupName?: string;
  trackingCodeSubgroupName?: string;
  events?: Array<{ status?: string; description?: string; code?: string }>;
  allowPartialDelivery?: boolean;
  codAmount?: number;
  originCodAmount?: number;
}
const RETURNABLE_FROM = new Set(["WAITING_SHIPPER","SHIPPED","DELIVERED","PAID","RETURNING","PARTIAL_RETURN","EXCHANGING"]);
function normalizeText(value: unknown): string {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
}
export function spxIndicatesReturning(info: SpxStatusInfo): boolean {
  if (info.returnedTime) return false;
  const texts = [info.statusText, info.trackingCodeGroupName, info.trackingCodeSubgroupName, info.events?.[0]?.status, info.events?.[0]?.description].map(normalizeText);
  return texts.some((text) => /\breturning\b/.test(text) || text.includes("return to sender") || text.includes("return to seller") || text.includes("dang hoan") || text.includes("hoan hang") || text.includes("tra ve nguoi gui") || text.includes("tra hang ve") || text.includes("cho hoan"));
}
/** Van don SPX da huy that: co canceled_time, hoac nhom trang thai portal
 *  la Cancelled. Duong cookie khong tra ma so trang thai nen truoc day
 *  don 0130 (van don huy tren SPX, chu "Cancelled — Cancelled") van bi
 *  coi la van don song va khong huy/xoa local duoc. */
export function spxIndicatesCancelled(info: SpxStatusInfo): boolean {
  if (info.canceledTime) return true;
  const texts = [info.statusText, info.trackingCodeGroupName, info.trackingCodeSubgroupName].map(normalizeText);
  return texts.some((text) => /^cancelled\b/.test(text.trim()) || /^canceled\b/.test(text.trim()) || text.includes("— cancelled") || text.includes("- cancelled") || text.includes("da huy"));
}
export function resolveSpxTerminalStatus(info: SpxStatusInfo, currentStatus: string): SpxTerminalStatus | null {
  if (info.returnedTime && RETURNABLE_FROM.has(currentStatus)) return "RETURNED";
  if (info.deliveredTime && (currentStatus === "WAITING_SHIPPER" || currentStatus === "SHIPPED")) return "DELIVERED";
  return null;
}
export function spxIndicatesPartialReturn(info: SpxStatusInfo): boolean {
  const texts = [info.statusText, info.trackingCodeGroupName, info.trackingCodeSubgroupName, info.events?.[0]?.status, info.events?.[0]?.description].map(normalizeText);
  if (texts.some((t) => t.includes("partial") || t.includes("mot phan"))) return true;
  // Giao mot phan da xay ra: SPX luu COD da dieu chinh khac COD goc va
  // don dang hoan/da giao mot phan (chua returned_time toan bo).
  return Boolean(
    info.allowPartialDelivery &&
      typeof info.codAmount === "number" &&
      typeof info.originCodAmount === "number" &&
      info.codAmount !== info.originCodAmount &&
      !info.returnedTime
  );
}

export function resolveSpxOrderStatus(info: SpxStatusInfo, currentStatus: string): SpxOrderStatus | null {
  if (
    spxIndicatesPartialReturn(info) &&
    RETURNABLE_FROM.has(currentStatus) &&
    currentStatus !== "PARTIAL_RETURN" &&
    !info.returnedTime
  )
    return "PARTIAL_RETURN";
  const terminal = resolveSpxTerminalStatus(info, currentStatus);
  if (terminal) return terminal;
  if (spxIndicatesReturning(info) && RETURNABLE_FROM.has(currentStatus) && currentStatus !== "RETURNING" && currentStatus !== "PARTIAL_RETURN") return "RETURNING";
  if (currentStatus === "WAITING_SHIPPER" && info.pickupTime) return "SHIPPED";
  return null;
}
