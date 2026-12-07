import { parseVietnameseAddress, type ParsedAddress } from "./vietnameseAddressParser";

export interface AddressCandidateMessage {
  id?: string;
  senderType?: string;
  content?: string;
  createdAt?: string;
  timestamp?: string;
  seq?: number;
  detectedAddress?: any;
}

export interface AddressCandidate {
  id: string;
  detail: string;
  hamlet: string;
  ward: string;
  district: string;
  province: string;
  fullText: string;
  sentAt: string;
  sourceLabel: string;
  messageIds: string[];
}

function messageTime(m: AddressCandidateMessage): number {
  const raw = m.createdAt || m.timestamp || "";
  const t = raw ? new Date(raw).getTime() : NaN;
  return Number.isNaN(t) ? 0 : t;
}

function completeness(p: ParsedAddress): number {
  return (
    (p.province ? 3 : 0) +
    (p.ward ? 2 : 0) +
    (p.district ? 2 : 0) +
    (p.detail ? 1 : 0) +
    (p.hamlet ? 1 : 0)
  );
}

function parseText(text: string, detected?: any): ParsedAddress | null {
  const parsed = text ? parseVietnameseAddress(text) : null;
  if (parsed?.fullText) return parsed;
  const d = detected?.parsed || detected;
  if (!d?.fullText && !d?.province && !d?.ward && !d?.district) return null;
  const detail = d.detail || "";
  const hamlet = d.hamlet || "";
  const ward = d.ward || "";
  const district = d.district || "";
  const province = d.province || "";
  return {
    original: text,
    detail,
    hamlet,
    ward,
    district,
    province,
    fullText:
      d.fullText || [detail, hamlet, ward, district, province].filter(Boolean).join(", "),
  };
}

function looksLikeAddressFragment(text: string): boolean {
  return /(số nhà|so nha|đường|duong|đg\.?|ngõ|ngo|ngách|ngach|hẻm|hem|thôn|thon|xóm|xom|ấp|ap|khu|xã|xa|phường|phuong|quận|quan|huyện|huyen|tỉnh|tinh|thành phố|thanh pho)/i.test(
    text
  );
}

/**
 * Ứng viên địa chỉ chỉ lấy từ tin của khách trong đúng hội thoại.
 * Ngoài từng tin riêng lẻ, còn gộp tối đa 4 tin khách liên tiếp gần
 * nhau (<= 3 phút) để nhận địa chỉ bị tách thành nhiều tin/dòng.
 * Kết quả mới nhất trước, khử trùng theo địa chỉ đã tách.
 */
export function extractAddressCandidates(
  messages: AddressCandidateMessage[],
  limit = 5
): AddressCandidate[] {
  const sorted = [...(messages || [])].sort((a, b) => {
    const dt = messageTime(a) - messageTime(b);
    if (dt !== 0) return dt;
    return (a.seq || 0) - (b.seq || 0);
  });

  const found: Array<AddressCandidate & { score: number; sentMs: number }> = [];
  const push = (
    parsed: ParsedAddress | null,
    window: AddressCandidateMessage[]
  ) => {
    if (!parsed?.fullText) return;
    const last = window[window.length - 1];
    const sentMs = messageTime(last);
    found.push({
      id: `${last.id || sentMs}-${parsed.fullText}`,
      detail: parsed.detail || "",
      hamlet: parsed.hamlet || "",
      ward: parsed.ward || "",
      district: parsed.district || "",
      province: parsed.province || "",
      fullText: parsed.fullText,
      sentAt: sentMs ? new Date(sentMs).toISOString() : "",
      sourceLabel: "Khách gửi trong tin nhắn",
      messageIds: window.map((m) => m.id || "").filter(Boolean),
      score: completeness(parsed),
      sentMs,
    });
  };

  for (let i = 0; i < sorted.length; i++) {
    const m = sorted[i];
    if (m.senderType !== "CUSTOMER" || !m.content) continue;
    push(parseText(m.content, m.detectedAddress), [m]);

    // Gộp các tin khách liên tiếp gần nhau. Chỉ nhận bản gộp khi nó
    // đầy đủ hơn từng tin riêng, tránh biến địa chỉ cũ + tin sau thành
    // một địa chỉ "mới" giả.
    for (let len = 2; len <= 4 && i + len - 1 < sorted.length; len++) {
      const window = sorted.slice(i, i + len);
      if (window.some((x) => x.senderType !== "CUSTOMER" || !x.content)) break;
      const times = window.map(messageTime);
      if (times.some((t) => !t)) break;
      if (times.some((t, idx) => idx > 0 && t - times[idx - 1] > 3 * 60 * 1000)) break;
      const joined = window.map((x) => x.content || "").join("\n");
      const combined = parseText(joined);
      if (!combined) continue;
      const bestSingle = Math.max(
        ...window.map((x) => {
          const p = parseText(x.content || "", x.detectedAddress);
          return p ? completeness(p) : 0;
        })
      );
      const fragmentCount = window.filter((x) =>
        looksLikeAddressFragment(x.content || "")
      ).length;
      if (completeness(combined) > bestSingle && fragmentCount >= 2) {
        push(combined, window);
      }
    }
  }

  const byKey = new Map<string, (typeof found)[number]>();
  for (const c of found) {
    const key = c.fullText.toLowerCase().replace(/\s+/g, " ").trim();
    const prev = byKey.get(key);
    if (
      !prev ||
      c.sentMs > prev.sentMs ||
      (c.sentMs === prev.sentMs && c.score > prev.score)
    ) {
      byKey.set(key, c);
    }
  }

  return [...byKey.values()]
    .sort((a, b) => b.sentMs - a.sentMs || b.score - a.score)
    .slice(0, limit)
    .map(({ score: _score, sentMs: _sentMs, ...candidate }) => candidate);
}

export function formatAddressCandidateTime(sentAt?: string): string {
  if (!sentAt) return "";
  const d = new Date(sentAt);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hourCycle: "h23",
    }).format(d);
  } catch {
    return "";
  }
}
