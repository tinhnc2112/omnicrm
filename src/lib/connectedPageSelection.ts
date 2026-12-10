/**
 * Chon Trang Facebook duoc phep dung cho webhook/config/token.
 * Chi Trang isConnected=true (isActive) moi duoc dung; Trang da go
 * khong duoc lam mac dinh ke ca khi default_page_id cu van tro vao no.
 */
export interface SelectablePage {
  pageId: string;
  isActive: boolean;
}

export function activePagesOnly<T extends SelectablePage>(pages: T[]): T[] {
  return pages.filter((p) => p.isActive === true);
}

export function pickDefaultActivePage<T extends SelectablePage>(
  pages: T[],
  defaultPageId: string | null | undefined
): T | undefined {
  const active = activePagesOnly(pages);
  return active.find((p) => p.pageId === defaultPageId) || active[0];
}
