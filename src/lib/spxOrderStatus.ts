// Map trạng thái SPX sang trạng thái đơn trong app.
// - returned_time -> RETURNED kể cả đơn đã DELIVERED/PAID/RETURNING.
// - Chữ hành trình báo đang hoàn, chưa có returned_time -> RETURNING.
// - Không kéo lùi RETURNED/CANCELLED; RETURNING không quay về DELIVERED
//   chỉ vì delivered_time cũ vẫn còn.
export type SpxTerminalStatus = "DELIVERED" | "RETURNED";
export type SpxOrderStatus = "WAITING_SHIPPER" | "SHIPPED" | "DELIVERED" | "RETURNING" | "PARTIAL_RETURN" | "RETURNED";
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
  // Dang ky dich vu giao mot phan (allow_partial_delivery=1), phi dich vu
  // hay chu "partial" trong ten dich vu KHONG phai bang chung khach da
  // nhan mot phan. Portal SPX con tra origin_cod_amount=0 cho van don
  // thuong chua giao; so COD hien tai voi 0 tung lam moi don tick giao
  // mot phan bi chuyen thang PARTIAL_RETURN ngay khi con Pending Pickup.
  //
  // Chi coi la Hoan 1 phan khi du ca ba moc:
  // 1) SPX da lay hang va da giao/giao mot phan;
  // 2) COD thuc thu giam so voi COD goc hop le (>0);
  // 3) phan con lai dang hoan ve shop hoac da co returned_time.
  const texts = [
    info.statusText,
    info.trackingCodeGroupName,
    info.trackingCodeSubgroupName,
    ...(info.events || []).flatMap((event) => [event.status, event.description]),
  ].map(normalizeText);
  const explicitPartialDelivery = texts.some(
    (text) =>
      text.includes("partial delivery") ||
      text.includes("partially delivered") ||
      text.includes("giao mot phan") ||
      text.includes("giao hang mot phan") ||
      text.includes("nhan mot phan")
  );
  const returning =
    Boolean(info.returnedTime) ||
    spxIndicatesReturning(info) ||
    texts.some(
      (text) =>
        text.includes("returning") ||
        text.includes("return to sender") ||
        text.includes("return to seller") ||
        text.includes("dang hoan") ||
        text.includes("hoan hang") ||
        text.includes("tra ve nguoi gui") ||
        text.includes("tra hang ve")
    );
  const codAdjusted =
    typeof info.codAmount === "number" &&
    Number.isFinite(info.codAmount) &&
    info.codAmount >= 0 &&
    typeof info.originCodAmount === "number" &&
    Number.isFinite(info.originCodAmount) &&
    info.originCodAmount > 0 &&
    info.codAmount < info.originCodAmount;
  const deliveryCompleted = Boolean(info.deliveredTime) || explicitPartialDelivery;
  return Boolean(
    info.allowPartialDelivery &&
      info.pickupTime &&
      deliveryCompleted &&
      codAdjusted &&
      returning
  );
}

function repairFalsePartialReturn(info: SpxStatusInfo): SpxOrderStatus | null {
  // Don tung bi gan PARTIAL_RETURN chi vi dang ky giao mot phan/COD goc 0:
  // tra ve dung moc SPX hien tai. Chi sua khi SPX cho bang chung ro rang;
  // thong tin thua thi giu nguyen, khong doan.
  if (info.returnedTime) return "RETURNED";
  if (info.deliveredTime) return "DELIVERED";
  if (spxIndicatesReturning(info)) return "RETURNING";
  if (info.pickupTime) return "SHIPPED";
  const texts = [info.statusText, info.trackingCodeGroupName, info.trackingCodeSubgroupName]
    .map(normalizeText);
  if (
    texts.some(
      (text) =>
        text.includes("pending pickup") ||
        text.includes("preparing to ship") ||
        text.includes("cho lay hang") ||
        text.includes("dang chuan bi hang")
    )
  )
    return "WAITING_SHIPPER";
  return null;
}

export function resolveSpxOrderStatus(info: SpxStatusInfo, currentStatus: string): SpxOrderStatus | null {
  if (spxIndicatesPartialReturn(info) && RETURNABLE_FROM.has(currentStatus)) {
    return currentStatus === "PARTIAL_RETURN" ? null : "PARTIAL_RETURN";
  }
  if (currentStatus === "PARTIAL_RETURN") return repairFalsePartialReturn(info);
  const terminal = resolveSpxTerminalStatus(info, currentStatus);
  if (terminal) return terminal;
  if (spxIndicatesReturning(info) && RETURNABLE_FROM.has(currentStatus) && currentStatus !== "RETURNING") return "RETURNING";
  if (currentStatus === "WAITING_SHIPPER" && info.pickupTime) return "SHIPPED";
  return null;
}
