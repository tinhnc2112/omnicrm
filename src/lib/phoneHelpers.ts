// Helper SDT nhe, tach khoi vietnameseAddressParser de store/UI khong
// keo theo bang dia gioi JSON (~425KB) chi de nhan dien SDT/nha mang.
// Parser dia chi re-export cac ham nay nen API cu khong doi.
import type { TelecomCarrier } from "@/types";

// Regex chuẩn nhận diện số điện thoại Việt Nam (10 chữ số)
// Hỗ trợ dấu cách, dấu chấm, dấu gạch nối, tiền tố +84
export const VIETNAMESE_PHONE_REGEX =
  /(?<!\d)(?:(?:\+84|0084|0)[\s.-]?[35789])(?:[\s./-]?[0-9]){8}(?!\d)/g;

const VIETTEL_PREFIXES = new Set([
  "086", "096", "097", "098", "032", "033", "034", "035", "036", "037", "038", "039",
]);
const MOBI_PREFIXES = new Set(["089", "090", "093", "070", "079", "077", "076", "078"]);
const VINA_PREFIXES = new Set(["088", "091", "094", "081", "082", "083", "084", "085"]);
const VNM_PREFIXES = new Set(["092", "056", "058"]);

/** Nhận diện nhà mạng viễn thông từ đầu số Việt Nam */
export function detectCarrier(phone: string): TelecomCarrier {
  const cleaned = phone.replace(/\D/g, "");
  const normalized = cleaned.startsWith("84") ? "0" + cleaned.slice(2) : cleaned;
  const prefix3 = normalized.slice(0, 3);
  if (VIETTEL_PREFIXES.has(prefix3)) return "Viettel";
  if (MOBI_PREFIXES.has(prefix3)) return "Mobifone";
  if (VINA_PREFIXES.has(prefix3)) return "Vinaphone";
  if (VNM_PREFIXES.has(prefix3)) return "Vietnamobile";
  return "Khác";
}

/** Trích xuất tất cả số điện thoại trong một đoạn văn bản */
export function extractPhonesFromText(text: string): string[] {
  // Do benchmark: quet dem chu so truoc cham hon regex truc tiep tren
  // van ban dai, nen chi thoat som theo do dai toi thieu.
  if (text.length < 9) return [];
  const matches = text.match(VIETNAMESE_PHONE_REGEX);
  if (!matches) return [];
  return Array.from(new Set(matches.map((p) => p.replace(/\s+/g, ""))));
}

/**
 * Chuan hoa SDT VN ve dang 0XXXXXXXXX (10 so, dau 03/05/07/08/09).
 * Chap nhan +84 / 0084 / 0, dau cach / cham / gach noi giua cac so.
 * Tra ve null neu khong phai SDT di dong VN hop le.
 */
export function normalizeVietnamesePhone(raw: string): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  let n = digits;
  if (n.startsWith("0084")) n = n.slice(4);
  else if (n.startsWith("84")) n = n.slice(2);
  if (!n.startsWith("0")) n = "0" + n;
  if (!/^0[35789]\d{8}$/.test(n)) return null;
  return n;
}
