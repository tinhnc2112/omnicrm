// Dinh dang ngay gio kieu Pancake cho Hop thu.
// - Danh sach hoi thoai: hom nay -> "HH:MM", hom qua -> "Hôm qua",
//   cung nam -> "DD/MM", khac nam -> "DD/MM/YYYY".
// - Tooltip tin nhan: "HH:MM, DD/MM/YYYY" day du.
//
// Ghi chu du lieu: tin cu trong kho JSON chi co `timestamp` dang "HH:MM"
// (khong co ngay) nen ngay lay tu updatedAt cua hoi thoai — giong cach import
// Neon tong hop createdAt. Neu tin co `createdAt` that (sau khi doi sang
// Neon) thi dung no, khong dung ngay suy ra nua.

export function toDate(input: unknown): Date | null {
  if (input === null || input === undefined) return null;
  let d: Date;
  if (input instanceof Date) {
    d = input;
  } else if (typeof input === "number") {
    d = new Date(input);
  } else if (typeof input === "string") {
    const s = input.trim();
    if (!s) return null;
    d = new Date(s);
  } else {
    return null;
  }
  return Number.isNaN(d.getTime()) ? null : d;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getDate() === b.getDate() &&
    a.getMonth() === b.getMonth() &&
    a.getFullYear() === b.getFullYear()
  );
}

const fmtHHMM = (d: Date) =>
  new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" }).format(d);
// Ghep tay "DD/MM" (khong dung Intl vi-VN cho day+month vi mot so ban ICU
// tra ve "22-11" thay vi "22/11").
const pad2 = (n: number) => String(n).padStart(2, "0");
const fmtDDMM = (d: Date) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
const fmtDDMMYYYY = (d: Date) =>
  `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;

/** Dinh dang ngay gio cho danh sach hoi thoai (kieu Pancake). */
export function formatListTime(input: unknown): string {
  const d = toDate(input);
  if (!d) {
    // Neu la chuoi hien thi san ("HH:MM" / "Hôm qua") thi tra nguyen.
    if (typeof input === "string" && input.trim()) return input.trim();
    return "";
  }
  const now = new Date();
  if (sameDay(d, now)) return fmtHHMM(d);
  const yesterday = new Date(now.getTime() - 86400000);
  if (sameDay(d, yesterday)) return "Hôm qua";
  if (d.getFullYear() === now.getFullYear()) return fmtDDMM(d);
  return fmtDDMMYYYY(d);
}

/** Dinh dang day du cho tooltip tin nhan: "HH:MM, DD/MM/YYYY". */
export function formatMessageTooltip(input: unknown): string {
  const d = toDate(input);
  if (!d) return "";
  return `${fmtHHMM(d)}, ${fmtDDMMYYYY(d)}`;
}

/** Ghep gio "HH:MM" cua tin voi ngay cua hoi thoai (updatedAt). */
function combineTimeWithDate(hhmm: string, baseDate: Date): Date | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim());
  if (!m) return null;
  const d = new Date(baseDate);
  d.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Ngay gio cua 1 tin nhan de hien tooltip.
 * Uu tien `createdAt` that (sau khi doi sang Neon); neu chua co thi ghep
 * gio `timestamp` ("HH:MM") voi ngay cua hoi thoai (updatedAt).
 * Tra null neu khong xac dinh duoc ngay gio.
 */
export function resolveMessageDate(
  msg: { timestamp?: string; createdAt?: unknown },
  convUpdatedAt?: string | number | Date | null
): Date | null {
  const fromCreatedAt = toDate((msg as { createdAt?: unknown }).createdAt);
  if (fromCreatedAt) return fromCreatedAt;
  const base = toDate(convUpdatedAt);
  if (base && msg.timestamp) {
    return combineTimeWithDate(msg.timestamp, base);
  }
  return null;
}
