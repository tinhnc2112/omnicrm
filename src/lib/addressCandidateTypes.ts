// Kieu + dinh dang thoi gian nhe cho goi y dia chi khach gui, tach khoi
// addressCandidates (keo parser + JSON dia gioi) de UI chi hien thi
// khong phai tai parser.
export interface AddressCandidate {
  id: string;
  detail: string;
  hamlet: string;
  ward: string;
  district: string;
  province: string;
  fullText: string;
  addressText: string;
  sentAt: string;
  sourceLabel: string;
  messageIds: string[];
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
