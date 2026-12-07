import { TelecomCarrier } from "@/types";
import {
  findDistrictInProvince,
  findWardInProvince,
  canonicalDistrictName,
  canonicalWardName,
  findUniqueDistrictNationwide,
  listProvinces,
} from "./vietnamAddressGazetteer";

// Regex chuẩn nhận diện số điện thoại Việt Nam (10 chữ số)
// Hỗ trợ dấu cách, dấu chấm, dấu gạch nối, tiền tố +84
export const VIETNAMESE_PHONE_REGEX =
  /(?<!\d)(?:(?:\+84|0084|0)[\s.-]?[35789])(?:[\s./-]?[0-9]){8}(?!\d)/g;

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

/**
 * Chuan hoa SDT VN ve dang 0XXXXXXXXX (10 so, dau 03/05/07/08/09).
 * Chap nhan +84 / 0084 / 0, dau cach / cham / gach noi giua cac so.
 * Tra ve null neu khong phai SDT di dong VN hop le.
 * (extractPhonesFromText chi cat chuoi tho — co the con dau cham/gach noi;
 * ham nay loai het ky tu khong phai so truoc khi kiem tra.)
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

export interface ParsedAddress {
  original: string;
  detail: string;
  hamlet: string;
  ward: string;
  district: string;
  province: string;
  fullText: string;
}

// Ha 1 ky tu co dau ve ky tu goc, GIU NGUYEN DO DAI chuoi (de chi so
// tren ban khong dau van khop voi ban goc khi cat chuoi).
const ACCENT_MAP: Record<string, string> = {
  à: "a", á: "a", ả: "a", ã: "a", ạ: "a",
  ă: "a", ắ: "a", ằ: "a", ẳ: "a", ẵ: "a", ặ: "a",
  â: "a", ấ: "a", ầ: "a", ẩ: "a", ẫ: "a", ậ: "a",
  đ: "d",
  è: "e", é: "e", ẻ: "e", ẽ: "e", ẹ: "e",
  ê: "e", ế: "e", ề: "e", ể: "e", ễ: "e", ệ: "e",
  ì: "i", í: "i", ỉ: "i", ĩ: "i", ị: "i",
  ò: "o", ó: "o", ỏ: "o", õ: "o", ọ: "o",
  ô: "o", ố: "o", ồ: "o", ổ: "o", ỗ: "o", ộ: "o",
  ơ: "o", ớ: "o", ờ: "o", ở: "o", ỡ: "o", ợ: "o",
  ù: "u", ú: "u", ủ: "u", ũ: "u", ụ: "u",
  ư: "u", ứ: "u", ừ: "u", ử: "u", ữ: "u", ự: "u",
  ỳ: "y", ý: "y", ỷ: "y", ỹ: "y", ỵ: "y",
};

function stripAccents(s: string): string {
  return s
    .toLowerCase()
    .split("")
    .map((ch) => ACCENT_MAP[ch] ?? ch)
    .join("");
}

// Tien to don vi hamlet (xom/thon/ap...) dung dau dia chi nong thon.
const HAMLET_PREFIXES = "xóm|thôn|ấp|khu phố|khu dân cư|khu|tổ|bản|làng";
const HAMLET_PREFIX_RE = new RegExp(`^(${HAMLET_PREFIXES})\\b`, "i");

// Doan chi gom hamlet, khong chua don vi hanh chinh khac — de khong
// nhan nham ca cum khong dau phay ("Xom 7 xa Tien Thang...") lam hamlet.
function isHamletSegment(segment: string): boolean {
  const s = segment.trim();
  if (!HAMLET_PREFIX_RE.test(s)) return false;
  const rest = s.replace(new RegExp(`^(${HAMLET_PREFIXES})\\s*`, "i"), "");
  return !/(xã|phường|phuong|quận|quan|huyện|huyen|tỉnh|tinh|thành phố|đường|duong|thị xã|thi xa|thị trấn|thi tran|hẻm|hem|ngõ|ngo|ngách|ngach)/i.test(rest);
}

// So nha dung dau doan: "So A148B", "17a", "180/73", "sn 17a".
function isHouseNumberSegment(segment: string): boolean {
  const s = segment.trim();
  return (
    /^(số|so|sn)\s+(nhà\s+)?[a-z0-9]+/i.test(s) ||
    /^\d+[a-zA-Z]?(?:\/\d+[a-zA-Z]?)?\b/.test(s)
  );
}

// Ten tinh/thanh khach hay viet (dang khong dau) -> ten hien thi.
// Gom ca ten cu van duoc dung (vi du Long An) vi khach van ghi theo ten cu.
//
// Bang duoc sinh TU BANG DIA GIOI (63 tinh) de khong tinh nao bi sot
// (truoc day ghi tay nen thieu Ha Nam va Ba Ria - Vung Tau): moi tinh
// sinh khoa ten tran khong dau, them bien the bo dau "-" va bien the
// viet lien khong khoang trang. Cac ten goi rieng (sai gon, hcm, sg...)
// ghi tay o duoi, de len tren neu trung khoa.
const HAND_PROVINCE_ALIASES: Array<[string, string]> = [
  ["thanh pho ho chi minh", "TP. Hồ Chí Minh"],
  ["ho chi minh", "TP. Hồ Chí Minh"],
  ["hochiminh", "TP. Hồ Chí Minh"],
  ["sai gon", "TP. Hồ Chí Minh"],
  ["saigon", "TP. Hồ Chí Minh"],
  ["tphcm", "TP. Hồ Chí Minh"],
  ["hcm", "TP. Hồ Chí Minh"],
  ["sg", "TP. Hồ Chí Minh"],
  ["ha noi", "TP. Hà Nội"],
  ["hanoi", "TP. Hà Nội"],
  ["hn", "TP. Hà Nội"],
  ["hai phong", "TP. Hải Phòng"],
  ["haiphong", "TP. Hải Phòng"],
  ["da nang", "TP. Đà Nẵng"],
  ["danang", "TP. Đà Nẵng"],
  ["dn", "TP. Đà Nẵng"],
  ["can tho", "TP. Cần Thơ"],
  ["cantho", "TP. Cần Thơ"],
  ["hue", "TP. Huế"],
  ["thua thien hue", "TP. Huế"],
  ["quang ninh", "Quảng Ninh"],
  ["hai duong", "Hải Dương"],
  ["hung yen", "Hưng Yên"],
  ["bac ninh", "Bắc Ninh"],
  ["bac giang", "Bắc Giang"],
  ["lang son", "Lạng Sơn"],
  ["thai nguyen", "Thái Nguyên"],
  ["vinh phuc", "Vĩnh Phúc"],
  ["phu tho", "Phú Thọ"],
  ["tuyen quang", "Tuyên Quang"],
  ["ha giang", "Hà Giang"],
  ["lao cai", "Lào Cai"],
  ["yen bai", "Yên Bái"],
  ["son la", "Sơn La"],
  ["dien bien", "Điện Biên"],
  ["lai chau", "Lai Châu"],
  ["cao bang", "Cao Bằng"],
  ["bac kan", "Bắc Kạn"],
  ["hoa binh", "Hòa Bình"],
  ["thai binh", "Thái Bình"],
  ["nam dinh", "Nam Định"],
  ["ninh binh", "Ninh Bình"],
  ["thanh hoa", "Thanh Hóa"],
  ["nghe an", "Nghệ An"],
  ["ha tinh", "Hà Tĩnh"],
  ["quang binh", "Quảng Bình"],
  ["quang tri", "Quảng Trị"],
  ["quang nam", "Quảng Nam"],
  ["quang ngai", "Quảng Ngãi"],
  ["binh dinh", "Bình Định"],
  ["phu yen", "Phú Yên"],
  ["khanh hoa", "Khánh Hòa"],
  ["ninh thuan", "Ninh Thuận"],
  ["binh thuan", "Bình Thuận"],
  ["kon tum", "Kon Tum"],
  ["gia lai", "Gia Lai"],
  ["dak lak", "Đắk Lắk"],
  ["dak nong", "Đắk Nông"],
  ["lam dong", "Lâm Đồng"],
  ["binh phuoc", "Bình Phước"],
  ["tay ninh", "Tây Ninh"],
  ["binh duong", "Bình Dương"],
  ["binhduong", "Bình Dương"],
  ["bd", "Bình Dương"],
  ["dong nai", "Đồng Nai"],
  ["ba ria vung tau", "Bà Rịa - Vũng Tàu"],
  ["vung tau", "Bà Rịa - Vũng Tàu"],
  ["long an", "Long An"],
  ["longan", "Long An"],
  ["tien giang", "Tiền Giang"],
  ["ben tre", "Bến Tre"],
  ["tra vinh", "Trà Vinh"],
  ["vinh long", "Vĩnh Long"],
  ["dong thap", "Đồng Tháp"],
  ["an giang", "An Giang"],
  ["kien giang", "Kiên Giang"],
  ["hau giang", "Hậu Giang"],
  ["soc trang", "Sóc Trăng"],
  ["bac lieu", "Bạc Liêu"],
  ["ca mau", "Cà Mau"],
];

function buildProvinceAliases(): Array<[string, string]> {
  const byKey = new Map<string, string>();
  for (const { name } of listProvinces()) {
    const bare = stripAccents(name.replace(/^TP\.\s*/i, "")).trim();
    if (!bare) continue;
    const variants = [bare];
    if (bare.includes(" - ")) variants.push(bare.replace(/ - /g, " "));
    const spaceless = bare.replace(/[\s-]+/g, "");
    if (spaceless !== bare) variants.push(spaceless);
    for (const key of variants) {
      if (!byKey.has(key)) byKey.set(key, name);
    }
  }
  for (const [key, display] of HAND_PROVINCE_ALIASES) {
    byKey.set(key, display); // ten goi tay thang neu trung khoa
  }
  return [...byKey.entries()];
}

const PROVINCE_ALIASES: Array<[string, string]> = buildProvinceAliases();

function findProvince(text: string): { name: string; start: number; end: number } | null {
  const norm = stripAccents(text);
  // Uu tien ten tinh co tien to ro rang ("tinh X", "tp X", "thanh pho X").
  // Ten phuong/xa co the trung ten tinh (vd phuong "Phu Tho Hoa" o HCM
  // chua ten tinh "Phu Tho"): neu chi lay ten xuat hien som nhat thi se
  // nhan nham tinh. Chi khi khong co tinh nao co tien to thi moi roi ve
  // cach cu (lay ten tran xuat hien som nhat).
  const pick = (requirePrefix: boolean) => {
    let best: { name: string; start: number; end: number } | null = null;
    for (const [key, display] of PROVINCE_ALIASES) {
      const prefix = requirePrefix
        ? "(?:tinh\\s+|tp\\.?\\s+|thanh pho\\s+)"
        : "(?:tinh\\s+|tp\\.?\\s+|thanh pho\\s+)?";
      const re = new RegExp(`\\b${prefix}${key.replace(/ /g, "\\s+")}\\b`, "g");
      let m: RegExpExecArray | null;
      while ((m = re.exec(norm)) !== null) {
        if (!best || m.index < best.start || (m.index === best.start && m[0].length > best.end - best.start)) {
          best = { name: display, start: m.index, end: m.index + m[0].length };
        }
        break; // chi lay lan xuat hien dau tien cua moi ten
      }
    }
    return best;
  };
  return pick(true) ?? pick(false);
}

// Doan tin nhan co chua dau hieu dia chi khong (de tach phan dia chi
// ra khoi cau chuyen dat hang, ten nguoi, so dien thoai...).
function hasAddressMarker(segment: string): boolean {
  if (
    /(ấp|xã|phường|phuong|quận|quan|huyện|huyen|tỉnh|tinh|thành phố|đường|duong|đg\.?|hẻm|ngõ|ngo|ngách|ngach|số nhà|so nha|thôn|xóm|bản|làng|khu dân cư|khu phố|khu|tổ|thị trấn|thị xã|q\.?\s*\d|f\.?\s*\d|p\.?\s*\d)/i.test(
      segment
    )
  ) {
    return true;
  }
  const norm = stripAccents(segment);
  return PROVINCE_ALIASES.some(([key]) => new RegExp(`\\b${key.replace(/ /g, "\\s+")}\\b`).test(norm));
}

function isPhoneOnlySegment(segment: string): boolean {
  if (/^(số điện thoại|sđt|sdt|điện thoại|dt)\b/i.test(segment.trim())) return true;
  const digits = segment.replace(/[\s.\-()]/g, "");
  return /^\d{9,11}$/.test(digits);
}

const ORDER_VERB_START =
  /^(cho|em|lấy|lay|mua|đặt|dat|gửi|gui|ship|giao|nhận|nhan|tổng|tong|tiền|tien|ck|chuyển khoản|chuyen khoan|ok|dạ|vâng|ạ|chi|anh)(?=[\s,;]|$)/i;

// Cat lay phan dia chi trong tin nhan: tu doan co dau hieu dia chi dau
// tien tro di, bo doan chi co so dien thoai va doan chuyen dat hang o cuoi.
function extractAddressPortion(text: string): string {
  const segments = text
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length <= 1) return text;

  let start = -1;
  for (let i = 0; i < segments.length; i++) {
    if (hasAddressMarker(segments[i])) {
      start = i;
      break;
    }
  }
  if (start === -1) return text;

  // Giu lai cac doan chi tiet dung TRUOC doan hanh chinh dau tien:
  // so nha, ngach/ngo/hem, duong/dg, khu/thon/xom. Vi du tin nhieu dong
  // "Ten khach / So nha 206 / Dg Tran Hung Dao 2 / Khu La Xuyen /
  // Xa Nam Sach / Thanh pho Hai Phong / SDT" phai giu tu "So nha",
  // chi bo ten khach o dong dau.
  const isDetailSegment = (segment: string) =>
    isHamletSegment(segment) ||
    isHouseNumberSegment(segment) ||
    /^(ngách|ngach|ngõ|ngo|hẻm|hem|đường|duong|đg\.?|khu|tổ|to)\b/i.test(segment.trim());
  for (let i = start - 1; i >= 0; i--) {
    if (isDetailSegment(segments[i])) {
      start = i;
    } else {
      break;
    }
  }

  const kept: string[] = [];
  for (let i = start; i < segments.length; i++) {
    const seg = segments[i];
    if (isPhoneOnlySegment(seg)) continue;
    if (i > start && !hasAddressMarker(seg) && ORDER_VERB_START.test(seg)) break;
    kept.push(seg);
  }
  let portion = kept.join(", ");

  // Trong doan dau tien, cat bo phan chuyen tro truoc tu dia chi manh
  // (vi du: "gừng mua dùng thử sản phẩm ở ấp 4" -> "ấp 4").
  // NGOAI LE QUAN TRONG: neu phan truoc ket thuc bang so nha dung truoc
  // ngach/ngo/hem/duong/pho (vi du "100g bot sa toi sn 17a ngach...") thi
  // cat tu so nha do, khong cat het (giu "17a ngach..."), cung khong giu
  // nguyen ca phan chuyen tro.
  const firstStrong = portion.search(/(ấp|xã|đường|hẻm|thôn|xóm|bản|làng|khu dân cư|tổ|khu phố|phường|quận|huyện|tỉnh|thị trấn|thị xã|số nhà|ngách|ngõ|(?<!thành\s)phố)/i);
  if (firstStrong > 0) {
    const prefix = portion.slice(0, firstStrong);
    // Phan truoc CHI la so nha ("So A148B, ", "17a ") hoac hamlet
    // ("Xom 7, ") thi GIU NGUYEN ca doan — do chinh la dia chi.
    const prefixIsJustHouseNumber =
      /^\s*(số|so|sn)\s+(nhà\s+)?[a-z0-9]+(?:\/[a-z0-9]+)?\s*,?\s*$/i.test(prefix) ||
      /^\s*\d+[a-zA-Z]?(?:\/\d+[a-zA-Z]?)?\s*,?\s*$/i.test(prefix);
    const prefixIsHamlet = new RegExp(`^\\s*(${HAMLET_PREFIXES})\\b`, "i").test(prefix);
    if (!prefixIsJustHouseNumber && !prefixIsHamlet) {
      const strongWord = (
        portion
          .slice(firstStrong)
          .match(/^(ấp|xã|đường|hẻm|thôn|xóm|bản|làng|khu dân cư|tổ|khu phố|phường|quận|huyện|tỉnh|thị trấn|thị xã|số nhà|ngách|ngõ|phố)/i) || [""]
      )[0].toLowerCase();
      const houseAtEnd = prefix.match(/(\d+[a-zA-Z]?(?:\/\d+[a-zA-Z]?)?)\s*$/);
      if (
        houseAtEnd &&
        ["ngách", "ngõ", "hẻm", "đường", "phố"].includes(strongWord)
      ) {
        portion = portion.slice(firstStrong - houseAtEnd[0].length);
      } else {
        // Phan truoc van la dia chi neu: bat dau bang so nha, co so kieu
        // 180/73, hoac ngach/ngo/hem/so/nha kem so -> GIU NGUYEN, khong cat.
        const prefixIsAddress =
          /^\s*\d/.test(prefix) ||
          /\d+\/\d+/.test(prefix) ||
          /(ngách|ngõ|hẻm|số|nhà)\s*\d/i.test(prefix);
        if (!prefixIsAddress) {
          portion = portion.slice(firstStrong);
        }
      }
    }
  }

  // Xoa so dien thoai va nhan "so dien thoai" con dinh trong dia chi.
  portion = portion
    .replace(VIETNAMESE_PHONE_REGEX, "")
    .replace(/\b(số điện thoại|sđt|sdt|điện thoại)\s*:?/gi, "")
    .replace(/,\s*,/g, ",")
    .replace(/^,|,$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return portion || text;
}

type SpanMatch = { value: string; start: number; end: number };

// Viet hoa chu cai dau moi tu (ten rieng khach viet thuong).
function capitalizeWords(str: string): string {
  return str
    .split(/\s+/)
    .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}

// Lay ket qua xuat hien SOM NHAT trong cac mau (cung vi tri thi lay mau dai hon).
function earliestMatch(text: string, patterns: RegExp[]): SpanMatch | null {
  let best: SpanMatch | null = null;
  for (const re of patterns) {
    const m = re.exec(text);
    if (m && m.index !== undefined) {
      if (!best || m.index < best.start || (m.index === best.start && m[0].length > best.end - best.start)) {
        best = { value: m[0], start: m.index, end: m.index + m[0].length };
      }
    }
  }
  return best;
}

function removeSpan(text: string, span: SpanMatch): string {
  return (text.slice(0, span.start) + " " + text.slice(span.end))
    .replace(/,\s*,/g, ",")
    .replace(/^,|,$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Boc tach va chuan hoa dia chi khach gui trong tin nhan.
 * Vi du: "Nha do 15 duong 218 cao lo f4 q8"
 * -> Detail: "Nhà đỏ 15 đường 218 Cao Lỗ"
 * -> Ward: "Phường 4"
 * -> District: "Quận 8"
 * -> Province: "" (khong ghi tinh thi khong mac dinh — gate day don se chan)
 * Vi du: "Xom 7, Thon 6, xa Tien Thang, huyen Ly Nhan, tinh Ha Nam"
 * -> Hamlet: "Xóm 7, Thôn 6"
 * -> Ward: "Xã Tiến Thắng"
 * -> District: "Huyện Lý Nhân"
 * -> Province: "Hà Nam"
 * Vi du tin dai: "cho em 2 hop, dia chi ap 4 xa Tan Trach huyen Can Duoc Long An
 * so dien thoai 09..." -> chi lay phan dia chi, bo chuyen dat hang va so dien thoai.
 */
export function parseVietnameseAddress(text: string): ParsedAddress | null {
  const clean = text.trim();
  if (!clean || clean.length < 8) return null;

  let working = extractAddressPortion(clean);

  // 0. Xom/thon/ap (hamlet): lay cac doan dau tien co tien to hamlet,
  // giu nguyen van ban goc, noi bang dau phay. Doan so nha dung truoc
  // hamlet (vd "So 12, Xom 7, ...") khong phai hamlet — bo qua khi
  // quet nhung giu lai trong working de xuong detail.
  let hamlet = "";
  {
    const segs = working.split(",").map((s) => s.trim()).filter(Boolean);
    const hamletIdx: number[] = [];
    for (let idx = 0; idx < segs.length; idx++) {
      const s = segs[idx];
      if (isHamletSegment(s)) {
        hamletIdx.push(idx);
        continue;
      }
      if (hamletIdx.length === 0 && isHouseNumberSegment(s)) continue;
      break;
    }
    if (hamletIdx.length > 0) {
      hamlet = hamletIdx.map((i) => segs[i]).join(", ");
      working = segs.filter((_, i) => !hamletIdx.includes(i)).join(", ");
    }
  }

  // 1. Tinh / TP: lay ten xuat hien som nhat trong tin (neu co 2 tinh thi
  // lay tinh dau tien, vi dia chi that thuong dung truoc dia chi cu).
  // KHONG mac dinh tinh khi khong tim thay: tra "" de gate day don
  // fail-closed thay vi day nham sang TP. Ho Chi Minh.
  let province = "";
  let provinceFound = false;
  const prov = findProvince(working);
  if (prov) provinceFound = true;
  if (prov) {
    province = prov.name;
    working = removeSpan(working, prov);
  }
  // Xoa sach ten tinh con sot (tin co 2 dia chi) khoi phan chi tiet.
  // CHI xoa ten co tien to ("tinh X", "tp X", "thanh pho X"): ten tran
  // khong tien to co the la mot phan cua ten phuong/xa (vd "Phu Tho"
  // trong "Phu Tho Hoa") — xoa tran se pha hong ten phuong/xa do.
  for (const [key] of PROVINCE_ALIASES) {
    working = working
      .replace(new RegExp(`\\b(?:tinh\\s+|tp\\.?\\s+|thanh pho\\s+)${key.replace(/ /g, "\\s+")}\\b`, "gi"), " ")
      .replace(/,\s*,/g, ",")
      .replace(/^,|,$/g, "")
      .trim();
  }

  // 2. Quan / Huyen / Thi xa: lay ket qua som nhat, roi xoa sach cac
  // mau quan/huyen con lai khoi phan chi tiet (tin co 2 dia chi).
  const DISTRICT_PATTERNS = [
    /(?<![A-Za-zÀ-ỹ])(?:q\.?|quan|quận)\s*([0-9]{1,2})\b/i,
    /\b(?:q\.?|quan|quận)\s*(bình thạnh|binh thanh|gò vấp|go vap|tân bình|tan binh|thủ đức|thu duc|bình tân|binh tan|phú nhuận|phu nhuan|tân phú|tan phu)\b/i,
    /\b(?:huyen|huyện)\s*([A-Za-zÀ-ỹ]+(?:\s+(?!huyện|huyen|quận|quan|tỉnh|tinh|thành phố|phường|phuong|xã|xa|ấp|ap|thị xã|thi xa|thị trấn|thi tran|cô|chú|bác|anh|chị|em|ông|bà|co|chu|bac|chi|ong|ba|số|so|điện thoại|dien thoai)[A-Za-zÀ-ỹ]+){0,2})/i,
    /\b(?:thi xa|thị xã)\s*([A-Za-zÀ-ỹ]+(?:\s+(?!huyện|huyen|quận|quan|tỉnh|tinh|thành phố|phường|phuong|xã|xa|ấp|ap|thị xã|thi xa|thị trấn|thi tran|cô|chú|bác|anh|chị|em|ông|bà|co|chu|bac|chi|ong|ba|số|so|điện thoại|dien thoai)[A-Za-zÀ-ỹ]+){0,2})/i,
  ];
  let district = "";
  const districtMatch = earliestMatch(working, DISTRICT_PATTERNS);
  if (districtMatch) {
    const raw = districtMatch.value;
    const num = raw.match(/([0-9]{1,2})/);
    const named = raw.match(
      /(bình thạnh|binh thanh|gò vấp|go vap|tân bình|tan binh|thủ đức|thu duc|bình tân|binh tan|phú nhuận|phu nhuan|tân phú|tan phu)/i
    );
    if (num && /^(?:q\.?|quan|quận)\s*[0-9]{1,2}$/i.test(raw)) {
      district = `Quận ${num[1]}`;
    } else if (named) {
      const dName = named[1].toLowerCase();
      if (dName.includes("binh thanh")) district = "Quận Bình Thạnh";
      else if (dName.includes("go vap")) district = "Quận Gò Vấp";
      else if (dName.includes("tan binh")) district = "Quận Tân Bình";
      else if (dName.includes("thu duc")) district = "TP. Thủ Đức";
      else if (dName.includes("binh tan")) district = "Quận Bình Tân";
      else if (dName.includes("phu nhuan")) district = "Quận Phú Nhuận";
      else if (dName.includes("tan phu")) district = "Quận Tân Phú";
    } else if (/^huyen|huyện/i.test(raw)) {
      district = "Huyện " + capitalizeWords(raw.replace(/^(huyen|huyện)\s*/i, "").trim());
    } else {
      district = "Thị xã " + capitalizeWords(raw.replace(/^(thi xa|thị xã)\s*/i, "").trim());
    }
    working = removeSpan(working, districtMatch);
    for (const re of DISTRICT_PATTERNS) {
      working = working
        .replace(new RegExp(re.source, "gi"), " ")
        .replace(/,\s*,/g, ",")
        .replace(/^,|,$/g, "")
        .trim();
    }
  }

  // 3. Phuong / Xa / Thi tran: lay ket qua som nhat, roi xoa sach cac
  // mau phuong/xa con lai khoi phan chi tiet.
  const WARD_PATTERNS = [
    /(?<![A-Za-zÀ-ỹ])(?:f\.?|p\.?|phuong|phường)\s*([0-9]{1,2})\b/i,
    /\b(?:phuong|phường)\s*([A-Za-zÀ-ỹ]+(?:\s+(?!huyện|huyen|quận|quan|tỉnh|tinh|thành phố|phường|phuong|xã|xa|ấp|ap|thị xã|thi xa|thị trấn|thi tran|cô|chú|bác|anh|chị|em|ông|bà|co|chu|bac|chi|ong|ba|số|so|điện thoại|dien thoai)[A-Za-zÀ-ỹ]+){0,2})/i,
    /\b(?:xa|xã)\s*([A-Za-zÀ-ỹ]+(?:\s+(?!huyện|huyen|quận|quan|tỉnh|tinh|thành phố|phường|phuong|xã|xa|ấp|ap|thị xã|thi xa|thị trấn|thi tran|cô|chú|bác|anh|chị|em|ông|bà|co|chu|bac|chi|ong|ba|số|so|điện thoại|dien thoai)[A-Za-zÀ-ỹ]+)?)/i,
    /\b(?:thi tran|thị trấn)\s*([A-Za-zÀ-ỹ]+(?:\s+(?!huyện|huyen|quận|quan|tỉnh|tinh|thành phố|phường|phuong|xã|xa|ấp|ap|thị xã|thi xa|thị trấn|thi tran|cô|chú|bác|anh|chị|em|ông|bà|co|chu|bac|chi|ong|ba|số|so|điện thoại|dien thoai)[A-Za-zÀ-ỹ]+){0,2})/i,
  ];
  let ward = "";
  const wardMatch = earliestMatch(working, WARD_PATTERNS);
  if (wardMatch) {
    const raw = wardMatch.value;
    const num = raw.match(/([0-9]{1,2})/);
    if (num && /^(?:f\.?|p\.?|phuong|phường)\s*[0-9]{1,2}$/i.test(raw)) {
      ward = `Phường ${num[1]}`;
    } else if (/^xa|xã/i.test(raw)) {
      ward = "Xã " + capitalizeWords(raw.replace(/^(xa|xã)\s*/i, "").trim());
    } else if (/^thi tran|thị trấn/i.test(raw)) {
      ward = "Thị trấn " + capitalizeWords(raw.replace(/^(thi tran|thị trấn)\s*/i, "").trim());
    } else {
      ward = "Phường " + capitalizeWords(raw.replace(/^(phuong|phường)\s*/i, "").trim());
    }
    // Truong hop xa viet lien khong co tu "huyen": "xa Tan Trach can
    // duoc co Dan" -> lay "can duoc" lam huyen.
    if (!district && /^xa|xã/i.test(wardMatch.value)) {
      const afterWard = working.slice(wardMatch.end);
      const following = afterWard.match(
        /^\s*,?\s*([A-Za-zÀ-ỹ]+(?:\s+[A-Za-zÀ-ỹ]+)?)(?=\s+(cô|chú|bác|anh|chị|em|ông|bà|co|chu|bac|chi|ong|ba)(?=[\s,;]|$)|[,;]|$)/i
      );
      if (following) {
        district = following[1]
          .split(/\s+/)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(" ");
        working = (working.slice(0, wardMatch.end) + " " + afterWard.slice(following[0].length)).trim();
      }
    }
    working = removeSpan(working, wardMatch);
    for (const re of WARD_PATTERNS) {
      working = working
        .replace(new RegExp(re.source, "gi"), " ")
        .replace(/,\s*,/g, ",")
        .replace(/^,|,$/g, "")
        .trim();
    }
  }

  // 3b. Dia gioi: lap cho trong con thieu + chuan hoa ten theo bang.
  // Van ban chuan hoa (khong dau, viet thuong) dai bang van ban goc nen
  // chi so van khop de cat chuoi.
  if (!district) {
    const dm = findDistrictInProvince(province, stripAccents(working));
    if (dm) {
      district = dm.name;
      working = removeSpan(working, dm);
    }
  }
  // Tin khong ghi tinh: thu tim huyen duy nhat tren toan quoc de
  // suy ra tinh (vi du chi ghi "quan Dong Da" -> Ha Noi).
  if (!provinceFound && !district) {
    const nm = findUniqueDistrictNationwide(stripAccents(working));
    if (nm) {
      district = nm.match.name;
      province = nm.province;
      working = removeSpan(working, nm.match);
    }
  }
  if (!ward) {
    const wm = findWardInProvince(province, stripAccents(working));
    if (wm) {
      ward = wm.name;
      working = removeSpan(working, wm);
    }
  }
  if (district) {
    const c = canonicalDistrictName(province, district);
    if (c) district = c;
  }
  if (ward) {
    const c = canonicalWardName(province, ward);
    if (c) ward = c;
  }

  // 4. Phan so nha & ten duong con lai
  let detail = working
    .replace(/,\s*,/g, ",")
    .replace(/^,|,$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  // "cho em 2 hop dia chi 123 ..." -> "123 ..."
  detail = detail.replace(/^.*?(địa chỉ|đc)\s+/i, "");
  // "... duong tay mo. nhe" -> "... duong tay mo"
  detail = detail
    .replace(/[\s.]+(nhé|nha|ạ|nhỉ|đấy|đó)\s*$/i, "")
    .replace(/[.]+$/g, "")
    .trim();
  detail = detail
    .replace(/\bđg\.?\b/gi, "đường")
    .replace(/\bduong\b/gi, "đường")
    .replace(/\bnha do\b/gi, "Nhà đỏ")
    .replace(/\bcao lo\b/gi, "Cao Lỗ")
    .replace(/\bnguyen trai\b/gi, "Nguyễn Trãi")
    .replace(/\ble loi\b/gi, "Lê Lợi")
    .replace(/^(địa chỉ|đc|ở|tại|giao (tới|đến|hàng)?)\s*/i, "");
  if (detail.length > 0) {
    detail = detail.charAt(0).toUpperCase() + detail.slice(1);
  }

  // Neu khong tim duoc cau truc quan/huyen hoac phuong/xa cu the thi tra ve null
  if (!district && !ward) {
    return null;
  }

  const parts = [detail, hamlet, ward, district, province].filter(Boolean);
  const fullText = parts.join(", ");

  return {
    original: text,
    detail,
    hamlet,
    ward,
    district,
    province,
    fullText,
  };
}
