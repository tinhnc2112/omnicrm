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

type MetaErrorLike = { metaCode?: number; metaSubcode?: number; message?: string };

/**
 * Meta rejected take_thread_control because Conversation Routing is not
 * enabled (or this app is not the default routing app). This does NOT by
 * itself prove another app holds the thread, so it must not block a direct
 * send attempt.
 */
export function isConversationRoutingUnavailableError(error: unknown): boolean {
  const e = error as MetaErrorLike | null;
  if (!e) return false;
  return e.metaCode === 27 || e.metaCode === 2018464 || e.metaSubcode === 2018464;
}

/** Meta errors confirming another app (e.g. Meta AI) holds the thread. */
export function isThreadControlledByAnotherAppError(error: unknown): boolean {
  const e = error as MetaErrorLike | null;
  if (!e) return false;
  if (e.metaSubcode === 2018300) return true;
  const msg = (e.message || "").toLowerCase();
  return (
    msg.includes("another app is controlling") ||
    msg.includes("controlling this thread") ||
    msg.includes("thread is controlled by another app")
  );
}

/** Any explicit Meta thread-control rejection (not a network ambiguity). */
export function isThreadControlError(error: unknown): boolean {
  return (
    isThreadControlledByAnotherAppError(error) ||
    isConversationRoutingUnavailableError(error)
  );
}

export interface SendWithThreadControlOptions<T> {
  send: () => Promise<T>;
  takeThreadControl: () => Promise<unknown>;
  markOwned: () => void;
  invalidate: () => void;
  onTakeError?: (error: unknown) => void;
}

/**
 * Send first; only take thread control after Meta explicitly says another
 * app controls the thread. This is essential when Conversation Routing is
 * off: take_thread_control then always fails with #27/2018464 even though a
 * direct send may be allowed.
 *
 * A retry happens only after an explicit Meta error response and a
 * successful take_thread_control, never after an ambiguous/network failure,
 * so a message whose delivery result is unknown is not sent twice.
 */
export async function sendWithThreadControlFallback<T>(
  options: SendWithThreadControlOptions<T>
): Promise<T> {
  try {
    const result = await options.send();
    options.markOwned();
    return result;
  } catch (sendError) {
    if (!isThreadControlError(sendError)) throw sendError;

    options.invalidate();
    try {
      await options.takeThreadControl();
    } catch (takeError) {
      options.onTakeError?.(takeError);
      // If the send itself confirmed another app holds the thread, keep
      // that as the actionable error. The routing failure explains why
      // OmniCRM could not take it back and the route maps both cases to
      // the Conversation Routing instruction.
      if (isThreadControlledByAnotherAppError(sendError)) throw sendError;
      throw takeError;
    }

    options.markOwned();
    return options.send();
  }
}
