// Pure quote-follow-up rules. No database or Meta calls here so the
// classification can be unit-tested with synthetic messages.

export interface QuoteEvidence {
  isQuote: boolean;
  reasons: string[];
  amountCount: number;
}

export type QuoteCandidateStatus =
  | "ELIGIBLE_24H"
  | "OUTSIDE_24H"
  | "COOLDOWN"
  | "EXCLUDED";

export interface QuoteCandidateFacts {
  hasPsid: boolean;
  isBlacklisted: boolean;
  hasOpenOrder: boolean;
  hasDeliveredOrder: boolean;
  hasPurchaseAfterQuote: boolean;
  lastCustomerAt: Date | null;
  lastCampaignSentAt: Date | null;
  hasActiveCampaign?: boolean;
}

export interface QuoteCandidateDecision {
  status: QuoteCandidateStatus;
  reason: string;
  eligibleNow: boolean;
}

export const QUOTE_FOLLOW_UP_COOLDOWN_DAYS = 30;
export const QUOTE_FOLLOW_UP_WINDOW_MS = 24 * 60 * 60 * 1000;

export function normalizeVietnameseText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

function countMoneyAmounts(normalized: string): number {
  const patterns = [
    // 45.000, 45,000, 1.250.000 (optional currency suffix)
    /\b\d{1,3}(?:[.,]\d{3})+(?:\s*(?:d|vnd|vnđ))?\b/g,
    // 45000đ / 45000 vnd
    /\b\d{3,7}\s*(?:d|vnd|vnđ)\b/g,
    // 45k, 45 nghìn, 1,2 triệu
    /\b\d+(?:[.,]\d+)?\s*(?:k|nghin|ngan|trieu)\b/g,
  ];
  const spans: Array<[number, number]> = [];
  for (const pattern of patterns) {
    for (const match of normalized.matchAll(pattern)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      // A phone number is a long digit run; the patterns above require
      // separators/currency, but keep this guard for malformed text.
      if (/^\d{9,11}$/.test(match[0].replace(/\D/g, "")) && !/[.,k]/.test(match[0])) {
        continue;
      }
      if (!spans.some(([s, e]) => start < e && end > s)) spans.push([start, end]);
    }
  }
  return spans.length;
}

const EXPLICIT_QUOTE_PHRASES = [
  "bao gia",
  "bang gia",
  "menu gia",
  "gia ban",
  "gia san pham",
  "gia cac loai",
  "gia tung loai",
  "gui gia",
  "gia nhu sau",
  "gia ben em",
  "gia nha em",
];

// Product/price context only. Shipping phrases ("phi ship", "mien ship")
// are deliberately absent: "phi ship 30k, tong 75k" is an order notice,
// not a quote. Matching is word-boundary based so "gia" inside
// "gia dinh"/"tham gia" and "hu" inside "thuong" do not count.
const PRICE_CONTEXT = [
  "gia",
  "combo",
  "100g",
  "200g",
  "500g",
  "1kg",
  "hu",
  "goi",
  "bot",
];

function hasPhrase(normalized: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(normalized);
}

const ORDER_OR_SHIPPING_ONLY = [
  "ma van don",
  "da giao thanh cong",
  "dang giao",
  "da gui hang",
  "cho chuyen hang",
  "xac nhan don",
  "don hang cua",
  "tong don",
  "tong thanh toan",
  "thu cod",
  "cap nhat van chuyen",
];

/**
 * A Page message counts as a quote only when the evidence is visible in
 * the text itself: an explicit price-list phrase, or money amounts with
 * product/price context. Order totals and shipping notices are excluded
 * unless the message explicitly says it is a price list.
 */
const NON_PRICE_GIA_PHRASES =
  /\b(tham gia|gia dinh|gia han|gia nhap|gia tang|gia tri|danh gia)\b/g;

export function classifyQuoteMessage(content: string): QuoteEvidence {
  const text = normalizeVietnameseText(content || "").replace(
    NON_PRICE_GIA_PHRASES,
    " "
  );
  const amountCount = countMoneyAmounts(text);
  const explicit = EXPLICIT_QUOTE_PHRASES.some((phrase) => hasPhrase(text, phrase));
  const hasPriceContext = PRICE_CONTEXT.some((phrase) => hasPhrase(text, phrase));
  const orderOrShipping = ORDER_OR_SHIPPING_ONLY.some((phrase) => hasPhrase(text, phrase));

  if (explicit && (amountCount > 0 || hasPhrase(text, "bang gia") || hasPhrase(text, "menu gia"))) {
    return {
      isQuote: true,
      amountCount,
      reasons: [
        "Có cụm báo giá/bảng giá",
        ...(amountCount > 0 ? [`Có ${amountCount} mức tiền`] : []),
      ],
    };
  }
  if (!orderOrShipping && amountCount >= 2 && hasPriceContext) {
    return {
      isQuote: true,
      amountCount,
      reasons: [`Có ${amountCount} mức tiền`, "Có ngữ cảnh sản phẩm/giá"],
    };
  }
  if (!orderOrShipping && amountCount === 1 && hasPhrase(text, "gia")) {
    return {
      isQuote: true,
      amountCount,
      reasons: ["Có 1 mức tiền", "Có ngữ cảnh giá"],
    };
  }
  return { isQuote: false, amountCount, reasons: [] };
}

export function decideQuoteCandidate(
  facts: QuoteCandidateFacts,
  now = new Date(),
  cooldownDays = QUOTE_FOLLOW_UP_COOLDOWN_DAYS
): QuoteCandidateDecision {
  if (!facts.hasPsid) {
    return { status: "EXCLUDED", reason: "Không còn PSID Messenger để gửi", eligibleNow: false };
  }
  if (facts.isBlacklisted) {
    return { status: "EXCLUDED", reason: "Khách đang bị chặn/đánh dấu xấu", eligibleNow: false };
  }
  if (facts.hasPurchaseAfterQuote) {
    return { status: "EXCLUDED", reason: "Đã có đơn mua sau lần báo giá gần nhất", eligibleNow: false };
  }
  if (facts.hasOpenOrder) {
    return { status: "EXCLUDED", reason: "Đang có đơn mở", eligibleNow: false };
  }
  if (facts.hasDeliveredOrder) {
    return { status: "EXCLUDED", reason: "Đã từng có đơn giao thành công/đã thu tiền", eligibleNow: false };
  }
  if (facts.hasActiveCampaign) {
    return { status: "EXCLUDED", reason: "Đang nằm trong hàng đợi một chiến dịch khác", eligibleNow: false };
  }
  if (!facts.lastCustomerAt) {
    return {
      status: "OUTSIDE_24H",
      reason: "Chưa ghi nhận tin nhắn của khách để mở cửa sổ 24 giờ",
      eligibleNow: false,
    };
  }
  if (now.getTime() - facts.lastCustomerAt.getTime() > QUOTE_FOLLOW_UP_WINDOW_MS) {
    return {
      status: "OUTSIDE_24H",
      reason: "Tin cuối của khách đã quá 24 giờ",
      eligibleNow: false,
    };
  }
  if (
    facts.lastCampaignSentAt &&
    now.getTime() - facts.lastCampaignSentAt.getTime() <
      cooldownDays * 24 * 60 * 60 * 1000
  ) {
    return {
      status: "COOLDOWN",
      reason: `Đã gửi chăm sóc báo giá trong ${cooldownDays} ngày gần đây`,
      eligibleNow: false,
    };
  }
  return {
    status: "ELIGIBLE_24H",
    reason: "Còn trong 24 giờ từ tin cuối của khách",
    eligibleNow: true,
  };
}

export function isOpenOrderStatus(status: string): boolean {
  return !["CANCELLED", "RETURNED", "DELIVERED", "PAID"].includes(status);
}

export function isDeliveredOrderStatus(status: string): boolean {
  return status === "DELIVERED" || status === "PAID";
}

export function isPurchaseOrderStatus(status: string): boolean {
  return status !== "CANCELLED" && status !== "RETURNED";
}

/** Normalised phone key for duplicate detection (last 9 digits). */
export function quotePhoneKey(raw?: string | null): string {
  const digits = (raw || "").replace(/\D/g, "").replace(/^84/, "0");
  return digits.length >= 9 ? digits.slice(-9) : "";
}

export interface QuoteDedupeIdentity {
  customerId: string;
  pageId: string;
  recipientPsid?: string | null;
  phone?: string | null;
}

/**
 * Keys that identify "the same person" across conversations/pages.
 * PSIDs are page-scoped, so the PSID key includes the page; the phone
 * key catches the same person appearing as two customer records (or on
 * two Pages) so they are not messaged twice in one campaign.
 */
export function quoteDedupeKeys(identity: QuoteDedupeIdentity): string[] {
  const keys = [`customer:${identity.customerId}`];
  if (identity.recipientPsid) {
    keys.push(`psid:${identity.pageId}:${identity.recipientPsid}`);
  }
  const phone = quotePhoneKey(identity.phone);
  if (phone) keys.push(`phone:${phone}`);
  return keys;
}

/**
 * Mark later duplicates in an already priority-sorted candidate list.
 * The first (best) row per person stays; duplicates become EXCLUDED.
 * Returns the number of distinct people kept.
 */
export function markDuplicateQuoteCandidates<
  T extends QuoteDedupeIdentity & { status: QuoteCandidateStatus; eligibleNow: boolean; reason: string }
>(candidates: T[]): number {
  const seen = new Set<string>();
  let kept = 0;
  for (const candidate of candidates) {
    const keys = quoteDedupeKeys(candidate);
    if (keys.some((key) => seen.has(key))) {
      candidate.status = "EXCLUDED";
      candidate.eligibleNow = false;
      candidate.reason = "Cùng khách đã có một hội thoại khác trong danh sách";
    } else {
      keys.forEach((key) => seen.add(key));
      kept += 1;
    }
  }
  return kept;
}

/**
 * A campaign recipient stores a PSID snapshot. Sending must use that
 * exact PSID only while it is still the customer's current PSID; if
 * the record was re-linked to someone else, skip instead of messaging
 * the wrong person.
 */
export function psidSnapshotStillCurrent(
  snapshotPsid: string | null | undefined,
  currentPsid: string | null | undefined
): boolean {
  return Boolean(snapshotPsid) && snapshotPsid === currentPsid;
}

export interface QuotePage<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export function paginateQuoteCandidates<T>(
  items: T[],
  limit?: number,
  offset?: number
): QuotePage<T> {
  const safeLimit = Number.isFinite(limit) && (limit as number) > 0
    ? Math.min(1000, Math.floor(limit as number))
    : items.length;
  const safeOffset = Number.isFinite(offset) && (offset as number) > 0
    ? Math.floor(offset as number)
    : 0;
  const page = items.slice(safeOffset, safeOffset + safeLimit);
  return {
    items: page,
    total: items.length,
    limit: safeLimit,
    offset: safeOffset,
    hasMore: safeOffset + page.length < items.length,
  };
}

/**
 * DB pre-filter hints for quote messages. This must be a SUPERSET of
 * classifyQuoteMessage: every message it calls a quote contains at
 * least one hint (explicit phrase, or a money amount which always
 * carries "000", a currency marker, a magnitude word, or a trailing
 * "k"). Filtering agent messages by these hints in the database
 * avoids scanning up to 50,000 arbitrary agent messages; the exact
 * classification still runs in JS on the narrowed set.
 */
export const QUOTE_DB_CONTAINS_HINTS: string[] = [
  // Explicit quote phrases, accented and unaccented.
  "báo giá", "bao gia",
  "bảng giá", "bang gia", "bang giá", "bảng gia",
  "menu giá", "menu gia",
  "giá bán", "gia ban",
  "giá sản phẩm", "gia san pham",
  "giá các loại", "gia cac loai",
  "giá từng loại", "gia tung loai",
  "gửi giá", "gui gia",
  "giá như sau", "gia nhu sau",
  "giá bên em", "gia ben em",
  "giá nhà em", "gia nha em",
  // Money amounts: 45.000 / 45,000 / 45000 all contain "000";
  // separator amounts without currency (45.500) contain ".<digit>"
  // or ",<digit>".
  "000",
  ".0", ".1", ".2", ".3", ".4", ".5", ".6", ".7", ".8", ".9",
  ",0", ",1", ",2", ",3", ",4", ",5", ",6", ",7", ",8", ",9",
  // Currency markers: 500đ, 45000 vnd/vnđ.
  "đ", "vnd", "vnđ",
  // Magnitude words: 45 nghìn/ngàn, 1,2 triệu.
  "nghìn", "nghin", "ngàn", "ngan", "triệu", "trieu",
  // "45k" followed by a non-word character (end-of-string is covered
  // by the endsWith hint below).
  "k ", "k,", "k.", "k)", "k]", "k!", "k?", "k:", "k;", "k\n", "k\r", "k/",
];

/** Prisma `content` filter (OR of contains/endsWith, insensitive). */
export function quoteMessageDbContentFilter(): {
  OR: Array<Record<string, unknown>>;
} {
  return {
    OR: [
      ...QUOTE_DB_CONTAINS_HINTS.map((hint) => ({
        content: { contains: hint, mode: "insensitive" },
      })),
      { content: { endsWith: "k", mode: "insensitive" } },
    ],
  };
}

/** JS mirror of the DB hint filter, for tests. */
export function messageMatchesQuoteDbHints(content: string): boolean {
  const text = (content || "").toLowerCase();
  return (
    QUOTE_DB_CONTAINS_HINTS.some((hint) => text.includes(hint)) ||
    text.endsWith("k")
  );
}
