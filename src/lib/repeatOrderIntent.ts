export interface RepeatOrderMessage {
  id: string;
  content: string;
  createdAt: Date | number | string;
}

export interface RepeatOrderIntent {
  messageId: string;
  messageCreatedAt: Date;
  confirmationMessageId: string;
}

function normalizeText(value: string): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const PRODUCT_RE =
  /\b(bot\s+(toi|hanh|gung|nghe|ot|rieng|sa|tieu)|combo|hu\s+bot|bot\s+\d|gia vi)\b/;
const IMPERATIVE_RE =
  /(^|\b)(cho\s+(em|chi|anh|minh)|lay\s+cho|dat\s+cho|gui\s+cho|em\s+lay|chi\s+lay|anh\s+lay|minh\s+lay|lay\s+\d|dat\s+\d|chot\s+don|dat\s+don|mua\s+them|lay\s+them|dat\s+them|lay\s+lai|dat\s+lai)(\b|$)/;
const REPEAT_RE =
  /\b(dat|lay|mua|gui)\s+(them|lai)\b|\bthem\s+(mot\s+)?(hu|goi|combo|don)\b|\bnhu\s+don\s+cu\b/;
const OLD_INFO_RE =
  /\b(dia chi|sdt|so dien thoai|so|thong tin)\s+cu\b|\bvan\s+dia chi\b|\bnhu\s+cu\b|\bdia chi\s+nhu\s+truoc\b|\bgui\s+ve\s+dia chi\s+cu\b/;
const INQUIRY_RE =
  /\b(gia|bao nhieu|xin gia|menu|tu van|co ban khong|co khong a|ship bao nhieu)\b/;
const CANCEL_RE = /\b(huy don|khong lay nua|thoi khong|khong mua nua|dung gui)\b/;

export function isExplicitProductOrder(value: string): boolean {
  const text = normalizeText(value);
  if (!text || CANCEL_RE.test(text)) return false;
  if (INQUIRY_RE.test(text) && !OLD_INFO_RE.test(text)) return false;
  return PRODUCT_RE.test(text) && IMPERATIVE_RE.test(text);
}

export function isOldInfoConfirmation(value: string): boolean {
  return OLD_INFO_RE.test(normalizeText(value));
}

/**
 * Detect a returning-customer order that does not resend a phone number.
 * A product order alone is not enough: the customer must either say it is
 * an additional/repeat order or confirm old address/phone details nearby.
 */
export function detectRepeatOrderIntent(
  messages: RepeatOrderMessage[]
): RepeatOrderIntent | null {
  const sorted = [...messages]
    .filter((m) => m.content)
    .sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );

  let latest: RepeatOrderIntent | null = null;
  for (let i = 0; i < sorted.length; i++) {
    const message = sorted[i];
    const text = normalizeText(message.content);
    const explicitOrder = isExplicitProductOrder(message.content);
    const repeatOrder = REPEAT_RE.test(text) && (PRODUCT_RE.test(text) || OLD_INFO_RE.test(text));
    if (!explicitOrder && !repeatOrder) continue;
    if (CANCEL_RE.test(text)) continue;

    const messageMs = new Date(message.createdAt).getTime();
    if (Number.isNaN(messageMs)) continue;

    let confirmation: RepeatOrderMessage | null = null;
    if (OLD_INFO_RE.test(text) || REPEAT_RE.test(text)) {
      confirmation = message;
    } else {
      confirmation =
        sorted.find((candidate) => {
          const candidateMs = new Date(candidate.createdAt).getTime();
          return (
            candidateMs >= messageMs &&
            candidateMs - messageMs <= 2 * 60 * 60 * 1000 &&
            isOldInfoConfirmation(candidate.content)
          );
        }) || null;
    }
    if (!confirmation) continue;

    latest = {
      messageId: message.id,
      messageCreatedAt: new Date(messageMs),
      confirmationMessageId: confirmation.id,
    };
  }
  return latest;
}
