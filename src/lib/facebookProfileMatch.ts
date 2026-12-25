/**
 * Khop chinh xac cho batch-save-profiles (Extension tra UID/avatar).
 *
 * Nguyen tac: chi gan UID/avatar khi dinh danh khop TUYET DOI va duy
 * nhat. Khop theo chuoi con (thread 123 nam trong /inbox/1234) hoac gan
 * cho ca hai khach khi customerId va threadId chi hai nguoi khac nhau
 * deu lam sai UID/avatar cua khach that.
 */

/**
 * Avatar that: https, hostname fbcdn.net/subdomain, khong phai anh mac
 * dinh va URL ky chua het han. URL fbcdn cua Facebook co tham so `oe`
 * (hex epoch giay); qua han thi Meta tra 403 nen phai coi nhu chua co
 * avatar de Extension quet lai va ghi de, thay vi giu URL chet vinh vien.
 * Con duoi 6 gio cung lam moi som de anh khong chet giua phien lam viec.
 */
export function fbcdnAvatarExpiryMs(url: unknown): number | null {
  if (typeof url !== "string") return null;
  try {
    const oe = new URL(url).searchParams.get("oe");
    if (!oe || !/^[0-9a-fA-F]+$/.test(oe)) return null;
    const seconds = Number.parseInt(oe, 16);
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
  } catch {
    return null;
  }
}

export function isRealFbcdnAvatar(
  url: unknown,
  nowMs: number = Date.now()
): url is string {
  if (typeof url !== "string") return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  if (host !== "fbcdn.net" && !host.endsWith(".fbcdn.net")) return false;
  // Anh placeholder mac dinh cua Facebook khong phai avatar that.
  if (parsed.pathname.includes("84628273_176159830277856")) return false;
  const expiryMs = fbcdnAvatarExpiryMs(url);
  if (expiryMs !== null && expiryMs <= nowMs + 6 * 60 * 60 * 1000) return false;
  return true;
}

/** Thread id chinh xac tu fbThreadUrl (doan sau /inbox/), khong khop tien to. */
export function exactThreadIdFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = String(url).match(/\/inbox\/(\d+)(?:[/?#]|$)/);
  return m ? m[1] : null;
}

export interface BatchProfileItem {
  globalId: string;
  threadId?: string;
  customerId?: string;
}

/**
 * Chon khach dich duy nhat cho mot item, hoac null khi khong chac chan:
 * - customerId duoc chi dinh thi phai ton tai; threadId (neu co) phai
 *   khop cung khach do, khop nguoi khac thi huy item.
 * - Chi co threadId thi thread phai chi dung 1 khach.
 */
export function resolveBatchProfileTarget(
  item: BatchProfileItem,
  knownCustomerIds: ReadonlySet<string>,
  customerIdsByThread: ReadonlyMap<string, ReadonlySet<string>>
): string | null {
  const threadTargets = item.threadId
    ? customerIdsByThread.get(item.threadId)
    : undefined;
  if (item.customerId) {
    if (!knownCustomerIds.has(item.customerId)) return null;
    if (threadTargets && threadTargets.size > 0 && !threadTargets.has(item.customerId)) {
      return null;
    }
    return item.customerId;
  }
  if (threadTargets && threadTargets.size === 1) {
    return [...threadTargets][0];
  }
  return null;
}

/**
 * Loc cac cap (customerId, globalId) xung dot trong cung mot batch:
 * mot UID duoc gan cho 2 khach, hoac mot khach nhan 2 UID khac nhau,
 * thi bo tat ca cac cap lien quan thay vi de cap cuoi ghi de.
 */
export function filterConflictingAssignments<T extends { customerId: string; globalId: string }>(
  assignments: T[]
): T[] {
  const customersByGlobal = new Map<string, Set<string>>();
  const globalsByCustomer = new Map<string, Set<string>>();
  for (const a of assignments) {
    if (!customersByGlobal.has(a.globalId)) customersByGlobal.set(a.globalId, new Set());
    customersByGlobal.get(a.globalId)!.add(a.customerId);
    if (!globalsByCustomer.has(a.customerId)) globalsByCustomer.set(a.customerId, new Set());
    globalsByCustomer.get(a.customerId)!.add(a.globalId);
  }
  return assignments.filter(
    (a) =>
      customersByGlobal.get(a.globalId)!.size === 1 &&
      globalsByCustomer.get(a.customerId)!.size === 1
  );
}
