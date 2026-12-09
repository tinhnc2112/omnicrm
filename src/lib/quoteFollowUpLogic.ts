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
    /\b\d{4,7}\s*(?:d|vnd|vnđ)\b/g,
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

const PRICE_CONTEXT = [
  "gia",
  "combo",
  "100g",
  "200g",
  "500g",
  "1kg",
  "hu",
  "goi",
  "bot ",
  "mien ship",
  "phi ship",
];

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
export function classifyQuoteMessage(content: string): QuoteEvidence {
  const text = normalizeVietnameseText(content || "");
  const amountCount = countMoneyAmounts(text);
  const explicit = EXPLICIT_QUOTE_PHRASES.some((phrase) => text.includes(phrase));
  const hasPriceContext = PRICE_CONTEXT.some((phrase) => text.includes(phrase));
  const orderOrShipping = ORDER_OR_SHIPPING_ONLY.some((phrase) => text.includes(phrase));

  if (explicit && (amountCount > 0 || text.includes("bang gia") || text.includes("menu gia"))) {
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
  if (!orderOrShipping && amountCount === 1 && text.includes("gia") && hasPriceContext) {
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
