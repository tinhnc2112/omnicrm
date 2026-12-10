// Kiem tra don du thong tin de day sang DVVC: SDT + dia chi + san pham.
// Dung chung cho: modal day don (client), nut tao van don SPX (client),
// route SPX action "create" va PATCH /api/orders (server). Gate va payload
// phai dung chung mot cach tach dia chi de khong lech nhau.
import { parseVietnameseAddress } from "./vietnameseAddressParser";
import { districtOfWard } from "./vietnamAddressGazetteer";
import {
  findNewWard,
  newProvinceCodeFromDisplay,
} from "./vietnamAddressGazetteerNew";

export type CarrierMissingField = "phone" | "address" | "products";

export const CARRIER_MISSING_LABELS: Record<CarrierMissingField, string> = {
  phone: "Số điện thoại",
  address: "Địa chỉ giao hàng",
  products: "Sản phẩm",
};

// SDT di dong VN 10 so (03/05/07/08/09), chap nhan +84 / 0084 / dau cach,
// dau cham, dau gach noi.
export function normalizeVnPhone(phone: string): string {
  const cleaned = (phone || "").replace(/[.\s-]/g, "");
  if (cleaned.startsWith("+84")) return "0" + cleaned.slice(3);
  if (cleaned.startsWith("0084")) return "0" + cleaned.slice(4);
  return cleaned;
}

export function isValidVnPhone(phone: string): boolean {
  return /^0[35789]\d{8}$/.test(normalizeVnPhone(phone));
}

export interface CarrierAddress {
  state: string; // tinh/thanh pho
  city: string; // quan/huyen (SPX goi la city)
  district: string; // phuong/xa (SPX goi la district)
  detail: string; // so nha, duong
}

// Tach dia chi giao hang thanh 4 phan SPX can. Tra null khi khong du:
// - truong co cau truc: can tinh + quan/huyen + (phuong/xa hoac so nha/duong).
// - dia chi viet tay: tach bang bo tach; neu chi co phuong/xa ma thieu
//   quan/huyen thi suy quan/huyen tu phuong theo bang dia gioi.
// - dia chi nong thon muc xa (khong thon/so nha): van du neu co du
//   tinh + quan/huyen + phuong/xa — SPX tu phan giai bang fuzzy_search,
//   detail co the rong (deliverRaw bo qua phan rong).
export function resolveCarrierAddress(order: any): CarrierAddress | null {
  const detailStructured = (order.detailAddress || "").trim();
  // Địa chỉ mới 2 cấp có cấu trúc: tỉnh + xã/phường, không huyện. Giữ
  // nguyên dạng này, không suy ngược thành huyện/xã cũ bằng parser cũ.
  const newProvinceCode = order.province
    ? newProvinceCodeFromDisplay(order.province)
    : null;
  if (
    newProvinceCode &&
    order.ward &&
    detailStructured &&
    findNewWard(newProvinceCode, order.ward)
  ) {
    // Tỉnh + phường/xã đã theo địa giới mới thì bỏ huyện cũ còn sót trong
    // dữ liệu (vd Hồ Chí Minh + Tân Uyên + Bình Cơ). Nếu giữ cả ba, payload
    // SPX thành địa chỉ trộn cũ/mới và bị SPX trả location not found.
    return {
      state: order.province,
      city: "",
      district: order.ward,
      detail: detailStructured,
    };
  }
  if (order.province && order.district && (detailStructured || order.ward)) {
    return {
      state: order.province,
      city: order.district,
      district: order.ward || "",
      detail: detailStructured,
    };
  }
  const text = order.customerAddress || order.fullAddress || "";
  const parsed = text ? parseVietnameseAddress(text) : null;
  if (!parsed) return null;
  // Dia chi tho theo dia gioi moi 2 cap (tinh + phuong/xa, khong huyen):
  // parser nhan duoc phuong/xa moi nhung khong co huyen de suy nguoc.
  // Day la dia chi hop le cho SPX, khong chan vi thieu cap huyen da bo.
  const parsedNewProvinceCode = parsed.province
    ? newProvinceCodeFromDisplay(parsed.province)
    : null;
  if (
    parsedNewProvinceCode &&
    parsed.ward &&
    !parsed.district &&
    findNewWard(parsedNewProvinceCode, parsed.ward)
  ) {
    return {
      state: parsed.province,
      city: "",
      district: parsed.ward,
      detail: [parsed.hamlet, (parsed.detail || "").trim()]
        .filter(Boolean)
        .join(", "),
    };
  }
  const district =
    parsed.district || (parsed.ward ? districtOfWard(parsed.province, parsed.ward) : null);
  const detail = (parsed.detail || "").trim();
  // Dia chi nong thon muc xa (vd "Xa An Hao, Thi xa Tinh Bien, tinh An Giang"):
  // khong co thon/so nha/duong nen detail rong, nhung du tinh + quan/huyen +
  // phuong/xa de SPX phan giai bang fuzzy_search (da kiem chung live 03/12:
  // fuzzy_search tra du province/city/detailed_address, uncertain_tag=0).
  // Chi can co quan/huyen + (phuong/xa hoac so nha) la du; detail rong thi
  // deliverRaw bo qua phan rong, SPX van phan giai duoc.
  // FAIL-CLOSED: bo tach tra province "" khi khong tim thay tinh (khong
  // mac dinh TP. Ho Chi Minh nua) — dia chi thieu tinh KHONG duoc day
  // sang DVVC, ke ca khi co du huyen + xa. Kiem tra rieng o day vi
  // resolveCarrierAddress chi yeu cau district + (ward hoac detail).
  if (!parsed.province) return null;
  if (!district || (!parsed.ward && !detail)) return null;
  return {
    state: parsed.province,
    city: district,
    district: parsed.ward || "",
    // Hamlet (thon/xom/ap) phai len nhan van don: bo tach tach rieng
    // hamlet khoi detail nen ghep lai o day.
    detail: [parsed.hamlet, detail].filter(Boolean).join(", "),
  };
}

// Dia chi "nhan ra duoc": dia chi viet tay cua khach thuong bi cat ngan
// ("...") nen bo tach khong tach duoc tinh/quan/phuong — nhung van du de
// giao neu co it nhat 2 trong 3 dau hieu: so nha, tu chi duong/khu,
// don vi hanh chinh. Chi dung cho day don hang loat (khong goi API
// hang); tao van don SPX that van can dia chi tach duoc day du.
// BO SUNG: dia chi nong thon muc xa (vd "Xa An Hao, Thi xa Tinh Bien,
// tinh An Giang") khong co so nha/duong/tho n nen chi co 1 dau hieu
// (don vi hanh chinh) — nhung co du 2 cap hanh chinh tro len (xa +
// huyen + tinh) thi van xac dinh duoc 1 xa cu the, SPX phan giai duoc
// bang fuzzy_search nen tinh la du.
const ADDRESS_NUMBER = /\d/;
const ADDRESS_STREET =
  /(đường|duong|số nhà|so nha|hẻm|hem|ngõ|ngo|ấp|ap|thôn|thon|khu|chung cư|chung cu|tòa|toa|đối diện|doi dien|chợ|cho)(?![\p{L}\p{N}_])/iu;
const ADDRESS_LOCALITY =
  /(phường|phuong|xã|xa|quận|quan|huyện|huyen|tỉnh|tinh|tp\.|thành phố|thanh pho)(?![\p{L}\p{N}_])/iu;
const ADDRESS_WARD = /(phường|phuong|xã|xa|thị trấn|thi tran)(?![\p{L}\p{N}_])/iu;
const ADDRESS_DISTRICT = /(quận|quan|huyện|huyen|thị xã|thi xa)(?![\p{L}\p{N}_])/iu;
const ADDRESS_PROVINCE = /(tỉnh|tinh|thành phố|thanh pho|tp\.)(?![\p{L}\p{N}_])/iu;

export function hasPlausibleAddress(order: any): boolean {
  if (order.province && order.district && (order.detailAddress || "").trim()) return true;
  // Dia chi moi 2 cap co cau truc: tinh + phuong/xa + chi tiet, khong
  // co huyen. Khong phu thuoc chuoi fullAddress co the con cu/trong.
  const newProvinceCode = order.province
    ? newProvinceCodeFromDisplay(order.province)
    : null;
  if (
    newProvinceCode &&
    order.ward &&
    (order.detailAddress || "").trim() &&
    findNewWard(newProvinceCode, order.ward)
  ) {
    return true;
  }
  const text = (order.customerAddress || order.fullAddress || "").trim();
  if (!text) return false;
  let adminLevels = 0;
  if (ADDRESS_WARD.test(text)) adminLevels++;
  if (ADDRESS_DISTRICT.test(text)) adminLevels++;
  if (ADDRESS_PROVINCE.test(text)) adminLevels++;
  // Can co phuong/xa (don vi cu the nhat) + it nhat 1 cap nua — neu chi
  // co huyen + tinh (khong xa) thi gate strict cung chan (can phuong/xa
  // hoac so nha) nen loose khong cho qua de khoi hien "du dieu kien" roi
  // lai bi chan luc tao van don.
  if (ADDRESS_WARD.test(text) && adminLevels >= 2) return true;
  let signals = 0;
  if (ADDRESS_NUMBER.test(text)) signals++;
  if (ADDRESS_STREET.test(text)) signals++;
  if (ADDRESS_LOCALITY.test(text)) signals++;
  return signals >= 2;
}

// SDT de in len van don: uu tien SDT khach hang, sau do SDT nguoi nhan.
// Tra "" khi khong co SDT hop le (don do se bi gate chan).
export function resolveCarrierPhone(order: any): string {
  const phone = order.customerPhone || order.receiverPhone || "";
  return isValidVnPhone(phone) ? normalizeVnPhone(phone) : "";
}

export interface CarrierValidation {
  ok: boolean;
  missing: CarrierMissingField[];
  missingLabels: string[];
}

// strictAddress = true: dia chi phai tach duoc day du tinh/quan/phuong +
// (so nha hoac phuong/xa) — dia chi nong thon muc xa (du tinh/quan/phuong,
// khong thon/so nha) van du vi SPX tu phan giai bang fuzzy_search.
// Mac dinh (day don hang loat): chap nhan dia chi "nhan ra duoc".
export function validateOrderForCarrier(
  order: any,
  opts?: { strictAddress?: boolean }
): CarrierValidation {
  const missing: CarrierMissingField[] = [];
  if (!isValidVnPhone(order.customerPhone || order.receiverPhone || "")) {
    missing.push("phone");
  }
  const addressOk = opts?.strictAddress ? !!resolveCarrierAddress(order) : hasPlausibleAddress(order);
  if (!addressOk) missing.push("address");
  const items = Array.isArray(order.items) ? order.items : [];
  if (!items.some((it: any) => Number(it.quantity) > 0)) missing.push("products");
  return {
    ok: missing.length === 0,
    missing,
    missingLabels: missing.map((m) => CARRIER_MISSING_LABELS[m]),
  };
}
