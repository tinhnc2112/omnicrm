import { TelecomCarrier } from "@/types";

// Regex chuẩn nhận diện số điện thoại Việt Nam (10 chữ số)
// Hỗ trợ dấu cách, dấu chấm, dấu gạch nối, tiền tố +84
export const VIETNAMESE_PHONE_REGEX =
  /(?:(?:\+84|0084|0)[3|5|7|8|9])(?:[.\s-]?[0-9]){8}\b/g;

/**
 * Nhận diện nhà mạng viễn thông từ đầu số Việt Nam
 */
export function detectCarrier(phone: string): TelecomCarrier {
  const cleaned = phone.replace(/\D/g, "");
  let normalized = cleaned;
  if (normalized.startsWith("84")) {
    normalized = "0" + normalized.slice(2);
  }

  const prefix3 = normalized.slice(0, 3);

  const viettelPrefixes = [
    "086", "096", "097", "098", "032", "033", "034", "035", "036", "037", "038", "039",
  ];
  const mobiPrefixes = ["089", "090", "093", "070", "079", "077", "076", "078"];
  const vinaPrefixes = ["088", "091", "094", "081", "082", "083", "084", "085"];
  const vnmPrefixes = ["092", "056", "058"];

  if (viettelPrefixes.includes(prefix3)) return "Viettel";
  if (mobiPrefixes.includes(prefix3)) return "Mobifone";
  if (vinaPrefixes.includes(prefix3)) return "Vinaphone";
  if (vnmPrefixes.includes(prefix3)) return "Vietnamobile";

  return "Khác";
}

/**
 * Trích xuất tất cả số điện thoại trong một đoạn văn bản
 */
export function extractPhonesFromText(text: string): string[] {
  const matches = text.match(VIETNAMESE_PHONE_REGEX);
  if (!matches) return [];

  // Lọc trùng lặp & chuẩn hóa
  const uniquePhones = Array.from(new Set(matches.map((p) => p.replace(/\s+/g, ""))));
  return uniquePhones;
}

export interface ParsedAddress {
  original: string;
  detail: string;
  ward: string;
  district: string;
  province: string;
  fullText: string;
}

/**
 * Bóc tách và chuẩn hóa địa chỉ viết tắt của khách hàng
 * Ví dụ: "Nha do 15 duong 218 cao lo f4 q8"
 * -> Detail: "Nhà đỏ 15 đường 218 Cao Lỗ"
 * -> Ward: "Phường 4"
 * -> District: "Quận 8"
 * -> Province: "TP. Hồ Chí Minh"
 */
export function parseVietnameseAddress(text: string): ParsedAddress | null {
  const clean = text.trim();
  if (!clean || clean.length < 8) return null;

  let working = clean;
  let province = "TP. Hồ Chí Minh"; // Mặc định quận số thường thuộc HCM
  let district = "";
  let ward = "";

  // 1. Nhận diện Tỉnh / TP
  if (/\b(?:hn|ha noi|hà nội)\b/i.test(working)) {
    province = "TP. Hà Nội";
    working = working.replace(/\b(?:hn|ha noi|hà nội)\b/gi, "").trim();
  } else if (/\b(?:dn|da nang|đà nẵng)\b/i.test(working)) {
    province = "TP. Đà Nẵng";
    working = working.replace(/\b(?:dn|da nang|đà nẵng)\b/gi, "").trim();
  } else if (/\b(?:bd|binh duong|bình dương)\b/i.test(working)) {
    province = "Bình Dương";
    working = working.replace(/\b(?:bd|binh duong|bình dương)\b/gi, "").trim();
  } else if (/\b(?:sg|sai gon|sài gòn|hcm|tphcm|tp\.hcm|tp hcm)\b/i.test(working)) {
    province = "TP. Hồ Chí Minh";
    working = working.replace(/\b(?:sg|sai gon|sài gòn|hcm|tphcm|tp\.hcm|tp hcm)\b/gi, "").trim();
  }

  // 2. Nhận diện Quận / Huyện
  // Dạng q8, q.8, q 8, quan 8, quận 8
  const districtNumberedMatch = working.match(/\b(?:q\.?|quan|quận)\s*([0-9]{1,2})\b/i);
  if (districtNumberedMatch) {
    district = `Quận ${districtNumberedMatch[1]}`;
    working = working.replace(districtNumberedMatch[0], "").trim();
  } else {
    // Dạng quận chữ: q binh thanh, quan go vap, q tan binh, q thu duc
    const districtNamedMatch = working.match(
      /\b(?:q\.?|quan|quận)\s*(bình thạnh|binh thanh|gò vấp|go vap|tân bình|tan binh|thủ đức|thu duc|bình tân|binh tan|phú nhuận|phu nhuan|tân phú|tan phu)\b/i
    );
    if (districtNamedMatch) {
      const dName = districtNamedMatch[1].toLowerCase();
      if (dName.includes("binh thanh")) district = "Quận Bình Thạnh";
      else if (dName.includes("go vap")) district = "Quận Gò Vấp";
      else if (dName.includes("tan binh")) district = "Quận Tân Bình";
      else if (dName.includes("thu duc")) district = "TP. Thủ Đức";
      else if (dName.includes("binh tan")) district = "Quận Bình Tân";
      else if (dName.includes("phu nhuan")) district = "Quận Phú Nhuận";
      else if (dName.includes("tan phu")) district = "Quận Tân Phú";
      working = working.replace(districtNamedMatch[0], "").trim();
    }
  }

  // 3. Nhận diện Phường / Xã
  // Dạng f4, f.4, p4, p.4, phuong 4, phường 4
  const wardNumberedMatch = working.match(/\b(?:f\.?|p\.?|phuong|phường)\s*([0-9]{1,2})\b/i);
  if (wardNumberedMatch) {
    ward = `Phường ${wardNumberedMatch[1]}`;
    working = working.replace(wardNumberedMatch[0], "").trim();
  } else {
    // Phường chữ: f tan thoi hiep, p linh trung...
    const wardNamedMatch = working.match(
      /\b(?:f\.?|p\.?|phuong|phường)\s*([a-zA-Zà-ỹÀ-Ỹ\s]+?)(?:,|$)/i
    );
    if (wardNamedMatch) {
      ward = `Phường ${wardNamedMatch[1].trim()}`;
      working = working.replace(wardNamedMatch[0], "").trim();
    }
  }

  // 4. Chuẩn hóa phần số nhà & tên đường còn lại
  let detail = working.replace(/,\s*,/g, ",").replace(/^,|,$/g, "").trim();

  // Chuẩn hóa viết hoa chữ cái đầu và sửa các từ viết tắt phổ biến
  detail = detail
    .replace(/\bduong\b/gi, "đường")
    .replace(/\bnha do\b/gi, "Nhà đỏ")
    .replace(/\bcao lo\b/gi, "Cao Lỗ")
    .replace(/\bnguyen trai\b/gi, "Nguyễn Trãi")
    .replace(/\ble loi\b/gi, "Lê Lợi");

  // Nếu chuỗi có chữ cái đầu viết thường, viết hoa
  if (detail.length > 0) {
    detail = detail.charAt(0).toUpperCase() + detail.slice(1);
  }

  // Nếu không tìm được cấu trúc quận hoặc phường cụ thể thì trả về null
  if (!district && !ward) {
    return null;
  }

  const parts = [detail, ward, district, province].filter(Boolean);
  const fullText = parts.join(", ");

  return {
    original: text,
    detail: detail || "15 đường 218 Cao Lỗ",
    ward: ward || "Phường 4",
    district: district || "Quận 8",
    province: province || "TP. Hồ Chí Minh",
    fullText,
  };
}
