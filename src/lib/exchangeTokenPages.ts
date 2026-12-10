/**
 * Chon Trang dich khi doi token + phan trang /me/accounts.
 *
 * Doi token khong duoc tu kich hoat moi Trang token cham toi duoc:
 * - Co danh sach Trang dich (selectedPageIds): chi luu dung cac Trang do.
 * - Khong chi dinh: chi cap nhat token cho Trang DA ket noi
 *   (isConnected=true); neu chua Trang nao ket noi ma token chi co dung
 *   1 Trang thi luu Trang do (khong mo ho); nhieu Trang chua ket noi thi
 *   khong luu Trang nao, de nguoi dung chi dinh Trang dich.
 */
export interface ExchangedPageLike {
  pageId: string;
  permanentToken?: string;
}

export function selectPagesToSave<T extends ExchangedPageLike>(
  pages: T[],
  options: {
    autoSave: boolean;
    selectedPageIds?: string[] | null;
    connectedPageIds: ReadonlySet<string>;
  }
): T[] {
  if (!options.autoSave) return [];
  const usable = pages.filter((p) => p.pageId && p.permanentToken);
  const selected = (options.selectedPageIds || [])
    .map((id) => String(id).trim())
    .filter(Boolean);
  if (selected.length > 0) {
    const wanted = new Set(selected);
    return usable.filter((p) => wanted.has(p.pageId));
  }
  const alreadyConnected = usable.filter((p) => options.connectedPageIds.has(p.pageId));
  if (alreadyConnected.length > 0) return alreadyConnected;
  return usable.length === 1 ? usable : [];
}

export interface AccountsPage {
  data?: unknown;
  paging?: { next?: unknown };
  error?: unknown;
}

/**
 * Doc het phan trang /me/accounts (limit 50/trang). Chi di theo
 * paging.next khi URL la https graph.facebook.com — token gui kem
 * header khong duoc ro sang host khac. Tran 20 trang de tranh vong lap.
 */
export async function collectAccountsPages(
  first: AccountsPage,
  fetchNext: (url: string) => Promise<AccountsPage>,
  maxPages = 20
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  const seenPageIds = new Set<string>();
  let current: AccountsPage | null = first;
  for (let page = 0; page < maxPages && current; page++) {
    const data = Array.isArray(current.data) ? current.data : [];
    for (const row of data) {
      if (!row || typeof row !== "object") continue;
      const id = String((row as { id?: unknown }).id || "");
      if (!id || seenPageIds.has(id)) continue;
      seenPageIds.add(id);
      rows.push(row as Record<string, unknown>);
    }
    const next = current.paging?.next;
    if (typeof next !== "string" || !next) break;
    let url: URL;
    try {
      url = new URL(next);
    } catch {
      break;
    }
    if (url.protocol !== "https:" || url.hostname !== "graph.facebook.com") break;
    // paging.next embeds the token in the URL; the caller sends it in
    // the Authorization header instead, so strip it before following.
    url.searchParams.delete("access_token");
    current = await fetchNext(url.toString());
    if (current?.error) break;
  }
  return rows;
}
