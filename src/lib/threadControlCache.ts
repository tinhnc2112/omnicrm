// In-process cache of "OmniCRM owns this Messenger thread" so the send
// path does not call take_thread_control before every message. Entries
// expire after TTL; a thread-control error from Meta invalidates the
// entry and the caller retries take_thread_control + send exactly once.

export const THREAD_CONTROL_TTL_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 2000;

const ownedUntil = new Map<string, number>();

function key(pageId: string, recipientPsid: string): string {
  return `${pageId}:${recipientPsid}`;
}

export function isThreadControlCached(
  pageId: string,
  recipientPsid: string,
  now = Date.now()
): boolean {
  const until = ownedUntil.get(key(pageId, recipientPsid));
  if (!until) return false;
  if (until <= now) {
    ownedUntil.delete(key(pageId, recipientPsid));
    return false;
  }
  return true;
}

export function markThreadControlOwned(
  pageId: string,
  recipientPsid: string,
  now = Date.now()
): void {
  if (ownedUntil.size >= MAX_ENTRIES) {
    const oldest = ownedUntil.keys().next().value;
    if (oldest !== undefined) ownedUntil.delete(oldest);
  }
  ownedUntil.set(key(pageId, recipientPsid), now + THREAD_CONTROL_TTL_MS);
}

export function invalidateThreadControl(pageId: string, recipientPsid: string): void {
  ownedUntil.delete(key(pageId, recipientPsid));
}

/** Meta errors meaning another app (e.g. Meta AI) holds the thread. */
export function isThreadControlError(error: unknown): boolean {
  const e = error as { metaCode?: number; metaSubcode?: number; message?: string } | null;
  if (!e) return false;
  if (e.metaSubcode === 2018300 || e.metaSubcode === 2018464) return true;
  if (e.metaCode === 27 || e.metaCode === 2018464) return true;
  const msg = (e.message || "").toLowerCase();
  return (
    msg.includes("another app is controlling") ||
    msg.includes("thread control") ||
    msg.includes("controlling this thread")
  );
}
