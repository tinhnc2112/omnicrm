// Pure security helpers (no imports): usable from edge middleware,
// node routes and unit tests alike.

/** Constant-time-ish text compare; length leak only (same as cronAuth). */
export function timingSafeEqualText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/**
 * Tiny TTL cache with a hard size cap. Used for the session-revocation
 * check (TTL a few seconds: revocation lags at most TTL on other
 * instances, and logout invalidates the local entry immediately).
 */
export class TtlCache<V> {
  private map = new Map<string, { value: V; expiresAt: number }>();
  private ttlMs: number;
  private maxEntries: number;
  private now: () => number;
  constructor(ttlMs: number, maxEntries = 1000, now: () => number = Date.now) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.now = now;
  }
  get(key: string): V | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt <= this.now()) {
      this.map.delete(key);
      return undefined;
    }
    return hit.value;
  }
  set(key: string, value: V): void {
    if (this.map.size >= this.maxEntries && !this.map.has(key)) {
      // Drop oldest insertion-order entries to stay bounded.
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, { value, expiresAt: this.now() + this.ttlMs });
  }
  delete(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
  get size(): number {
    return this.map.size;
  }
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/;
export function isValidEntityId(value: unknown): value is string {
  return typeof value === "string" && ID_RE.test(value);
}

/** Emoji accepted for message reactions (the set the inbox UI offers). */
export const ALLOWED_REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "😡"] as const;
export function isAllowedReactionEmoji(value: unknown): value is string {
  return typeof value === "string" && (ALLOWED_REACTION_EMOJIS as readonly string[]).includes(value);
}

export interface ReactionEntry {
  emoji: string;
  count: number;
  users: string[];
}

/**
 * Set (or clear, when emoji is null) the current agent's own reaction,
 * preserving other users' reactions. Idempotent: setting the same emoji
 * twice keeps one entry. This is internal-only state; Meta's Send API
 * has no endpoint for a Page to react to a user message.
 */
export function applyOwnReaction(
  current: unknown,
  emoji: string | null,
  ownName = "Bạn"
): ReactionEntry[] {
  const list: ReactionEntry[] = Array.isArray(current)
    ? current
        .filter(
          (r): r is ReactionEntry =>
            !!r && typeof r === "object" && typeof (r as ReactionEntry).emoji === "string"
        )
        .map((r) => ({
          emoji: r.emoji,
          users: Array.isArray(r.users) ? r.users.filter((u) => typeof u === "string") : [],
          count: 0,
        }))
    : [];
  for (const r of list) r.users = r.users.filter((u) => u !== ownName);
  const kept = list.filter((r) => r.users.length > 0);
  if (emoji) {
    const existing = kept.find((r) => r.emoji === emoji);
    if (existing) existing.users.push(ownName);
    else kept.push({ emoji, count: 0, users: [ownName] });
  }
  for (const r of kept) r.count = r.users.length;
  return kept;
}

/**
 * Validate a Facebook profile URL before persisting it. Rejects
 * javascript:/data: URLs, look-alike hosts, embedded credentials and
 * non-standard ports. Search URLs already stored by the app stay valid.
 */
export function validateFacebookProfileUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw || raw.length > 500) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "443") return null;
  const host = u.hostname.toLowerCase();
  if (!["facebook.com", "www.facebook.com", "m.facebook.com", "fb.com", "www.fb.com"].includes(host)) {
    return null;
  }
  if (!/^\/[A-Za-z0-9_.\-/]*$/.test(u.pathname)) return null;
  return u.toString();
}

function isLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]";
}

/**
 * publicDomain must be HTTPS (Meta fetches attachments/webhooks from it);
 * plain HTTP is only acceptable for localhost development.
 */
export function validatePublicDomain(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim().replace(/\/+$/, "");
  if (!raw || raw.length > 500) return null;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (u.username || u.password) return null;
  if (u.protocol === "https:") return raw;
  if (u.protocol === "http:" && isLocalHostname(u.hostname)) return raw;
  return null;
}

export function isHttpsOrLocalhostUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" || (u.protocol === "http:" && isLocalHostname(u.hostname));
  } catch {
    return false;
  }
}
