// Kiem tra don du thong tin de day sang DVVC: SDT + dia chi + san pham.
// Dung chung cho: modal day don (client), nut tao van don SPX (client),
// route SPX action "create" va PATCH /api/orders (server). Gate va payload
// phai dung chung mot cach tach dia chi de khong lech nhau.
import { parseVietnameseAddress } from "./vietnameseAddressParser";
import {
  canonicalDistrictName,
  canonicalWardName,
  districtOfWard,
  normalizeVietnamese,
  wardBelongsToDistrict,
} from "./vietnamAddressGazetteer";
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
  // Hai mo hinh dia chi KHONG duoc tron:
  // - old / addressVersion 0: dia chi cu 3 cap tinh -> quan/huyen ->
  //   phuong/xa. SPX payload: state=tinh, city=huyen, district=xa.
  // - new / addressVersion 2: dia chi moi sau sap nhap 2 cap tinh ->
  //   phuong/xa, khong con quan/huyen. SPX payload: state=tinh,
  //   city=xa/phuong, district rong (truong district o day giu ten
  //   phuong/xa de cac ham cu doc, city de rong de khong tron cap).
  era: "old" | "new";
  addressVersion: 0 | 2;
  state: string; // tinh/thanh pho
  city: string; // old: quan/huyen; new: rong
  district: string; // phuong/xa
  detail: string; // so nha, duong
  // Dia chi goc anh/khach da dien, giu nguyen trong phan chi tiet gui
  // SPX. Truong tuyen 2 cap chi dung noi bo lay ma tuyen khi SPX yeu
  // cau; chung khong duoc ghi de/lam hong dia chi goc nay.
  originalAddress: string;
}

export interface StructuredAddressFields {
  province: string;
  district: string;
  ward: string;
  detail: string;
  originalAddress: string;
  repaired: boolean;
}

export function normalizeAddressTokens(value: string): string {
  return normalizeVietnamese(value || "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenContainsAddressPhrase(haystack: string, phrase: string): boolean {
  const h = normalizeAddressTokens(haystack);
  const n = normalizeAddressTokens(phrase);
  return !!n && ` ${h} `.includes(` ${n} `);
}

function composeAddress(detail: string, ward: string, district: string, province: string): string {
  const out: string[] = [];
  for (const part of [detail, ward, district, province]) {
    const value = (part || "").trim();
    if (!value) continue;
    const joined = out.join(", ");
    // Exact segment/token de-duplication only. Substring de-duplication
    // used to swallow a short detail inside a ward name (or vice versa).
    if (joined && tokenContainsAddressPhrase(joined, value)) continue;
    out.push(value);
  }
  return out.join(", ");
}

function isNewStructuredAddress(province: string, ward: string): boolean {
  const code = province ? newProvinceCodeFromDisplay(province) : null;
  return !!(code && ward && findNewWard(code, ward));
}

/**
 * Repair structured fields that were split incorrectly in the past.
 *
 * The entered/full address is the source of truth. Split fields are only
 * routing hints. A truncated ward/district is completed from a stray
 * token left in detail (for example detail "..., Ba" + ward
 * "Thi tran Cat" -> "Thi tran Cat Ba") only when the completed phrase is
 * a real gazetteer unit and the ward belongs to the entered district.
 * If the full entered address parses to a valid admin triple while the
 * stored split fields do not, the parsed triple wins. Nothing is guessed
 * from a same-named ward in another district/province.
 */
export function repairStructuredAddressFields(input: {
  province?: string | null;
  district?: string | null;
  ward?: string | null;
  detail?: string | null;
  detailAddress?: string | null;
  fullAddress?: string | null;
  customerAddress?: string | null;
}): StructuredAddressFields {
  let province = (input.province || "").trim();
  let district = (input.district || "").trim();
  let ward = (input.ward || "").trim();
  let detail = (input.detail ?? input.detailAddress ?? "").trim();
  let entered = (input.customerAddress || input.fullAddress || "").trim();
  let repaired = false;
  // Some edit screens stored the whole entered address in detailAddress.
  // Treat that as the entered original, not as house detail to be joined
  // again with ward/district/province.
  if (
    detail &&
    detail.length > 20 &&
    (detail === entered ||
      ((province && tokenContainsAddressPhrase(detail, province)) &&
        ((ward && tokenContainsAddressPhrase(detail, ward)) ||
          (district && tokenContainsAddressPhrase(detail, district)))))
  ) {
    if (!entered) entered = detail;
    const parsedDetailCopy = parseVietnameseAddress(detail);
    if (parsedDetailCopy) {
      detail = [parsedDetailCopy.hamlet, parsedDetailCopy.detail]
        .filter(Boolean)
        .join(", ");
      repaired = true;
    }
  }

  const oldAdminValid = () =>
    !!(
      province &&
      district &&
      ward &&
      canonicalDistrictName(province, district) &&
      canonicalWardName(province, ward) &&
      wardBelongsToDistrict(province, district, ward)
    );
  const adminValid = () => {
    if (!province || !ward) return false;
    if (isNewStructuredAddress(province, ward) && !oldAdminValid()) return true;
    if (!district) return false;
    return oldAdminValid();
  };

  if (entered) {
    const parsed = parseVietnameseAddress(entered);
    if (parsed?.province && parsed.ward) {
      const parsedValid =
        (!parsed.district && isNewStructuredAddress(parsed.province, parsed.ward)) ||
        !!(
          parsed.district &&
          canonicalDistrictName(parsed.province, parsed.district) &&
          canonicalWardName(parsed.province, parsed.ward) &&
          wardBelongsToDistrict(parsed.province, parsed.district, parsed.ward)
        );
      if (parsedValid) {
        const adminDiffers =
          normalizeVietnamese(province) !== normalizeVietnamese(parsed.province) ||
          normalizeVietnamese(district) !== normalizeVietnamese(parsed.district) ||
          normalizeVietnamese(ward) !== normalizeVietnamese(parsed.ward);
        if (adminDiffers || !adminValid()) {
          const structuredWasValid = adminValid();
          province = parsed.province;
          district = parsed.district;
          ward = parsed.ward;
          const parsedDetail = [parsed.hamlet, parsed.detail].filter(Boolean).join(", ");
          // The entered address is the source of truth. Keep a longer
          // structured detail only when it already contains the parsed
          // detail (landmark/house detail), otherwise use parsed detail
          // so a truncated token such as stray "Ba" is removed.
          if (
            parsedDetail &&
            (!structuredWasValid || !tokenContainsAddressPhrase(detail, parsedDetail))
          ) {
            detail = parsedDetail;
          }
          repaired = true;
        }
      }
    }
  }

  const completeFromDetail = (kind: "ward" | "district"): boolean => {
    const current = kind === "ward" ? ward : district;
    if (!province || !current || !detail) return false;
    const canonicalCurrent =
      kind === "ward"
        ? canonicalWardName(province, current)
        : canonicalDistrictName(province, current);
    if (
      canonicalCurrent &&
      (kind === "district" || !district || wardBelongsToDistrict(province, district, canonicalCurrent))
    ) {
      return false;
    }
    const segments = detail.split(",").map((s) => s.trim()).filter(Boolean);
    const candidates: Array<{ suffix: string; nextDetail: string }> = [];
    segments.forEach((segment, index) => {
      if (segment.split(/\s+/).length <= 3) {
        candidates.push({
          suffix: segment,
          nextDetail: segments.filter((_, i) => i !== index).join(", "),
        });
      }
    });
    const words = detail.split(/\s+/).filter(Boolean);
    for (let count = 1; count <= Math.min(2, words.length - 1); count++) {
      candidates.push({
        suffix: words.slice(-count).join(" "),
        nextDetail: words.slice(0, -count).join(" ").replace(/,\s*$/, ""),
      });
    }
    for (const candidate of candidates) {
      const completed = `${current} ${candidate.suffix}`.trim();
      const canonical =
        kind === "ward"
          ? canonicalWardName(province, completed)
          : canonicalDistrictName(province, completed);
      if (!canonical) continue;
      if (
        kind === "ward" &&
        district &&
        !wardBelongsToDistrict(province, district, canonical)
      ) {
        continue;
      }
      if (kind === "district" && ward && !wardBelongsToDistrict(province, canonical, ward)) {
        continue;
      }
      if (kind === "ward") ward = canonical;
      else district = canonical;
      detail = candidate.nextDetail;
      repaired = true;
      return true;
    }
    return false;
  };

  // District first so ward completion can be parent-checked.
  completeFromDetail("district");
  completeFromDetail("ward");

  const canonicalDistrict = province && district ? canonicalDistrictName(province, district) : null;
  if (canonicalDistrict && canonicalDistrict !== district) {
    district = canonicalDistrict;
    repaired = true;
  }
  const canonicalWard = province && ward ? canonicalWardName(province, ward) : null;
  if (
    canonicalWard &&
    canonicalWard !== ward &&
    (!district || wardBelongsToDistrict(province, district, canonicalWard))
  ) {
    ward = canonicalWard;
    repaired = true;
  }

  if (province && ward && isNewStructuredAddress(province, ward) && !oldAdminValid()) {
    if (district) repaired = true;
    district = "";
  }
  const composed = composeAddress(detail, ward, district, province);
  let originalAddress = composed || entered;
  if (entered) {
    const enteredHasAdmin =
      (!ward || tokenContainsAddressPhrase(entered, ward)) &&
      (!province || tokenContainsAddressPhrase(entered, province));
    if (enteredHasAdmin && (adminValid() || (province && (district || ward)))) {
      originalAddress = entered;
    } else if (adminValid() || (province && (district || ward))) {
      // Preserve landmarks/order from the entered text and append only
      // admin units not already present as whole token phrases.
      originalAddress = composeAddress(entered, ward, district, province);
    } else {
      originalAddress = entered;
    }
  }
  return { province, district, ward, detail, originalAddress, repaired };
}

// Tach dia chi giao hang thanh 4 phan SPX can. Tra null khi khong du:
// - truong co cau truc: can tinh + quan/huyen + (phuong/xa hoac so nha/duong).
// - dia chi viet tay: tach bang bo tach; neu chi co phuong/xa ma thieu
//   quan/huyen thi suy quan/huyen tu phuong theo bang dia gioi.
// - dia chi nong thon muc xa (khong thon/so nha): van du neu co du
//   tinh + quan/huyen + phuong/xa — SPX tu phan giai bang fuzzy_search,
//   detail co the rong (deliverRaw bo qua phan rong).
export function resolveCarrierAddress(order: any): CarrierAddress | null {
  const repaired = repairStructuredAddressFields(order);
  const detailStructured = repaired.detail;
  // Địa chỉ mới 2 cấp có cấu trúc: tỉnh + xã/phường, không huyện. Giữ
  // nguyên dạng này, không suy ngược thành huyện/xã cũ bằng parser cũ.
  const newProvinceCode = repaired.province
    ? newProvinceCodeFromDisplay(repaired.province)
    : null;
  // Anh dien du 3 cap cu hop le (tinh -> huyen -> xa) thi giu dung mo
  // hinh cu, ke ca khi ten xa cung ton tai o dia gioi moi 2 cap. Chi
  // khi bo ba cu khong hop le (huyen cu con sot + xa moi, vd Ho Chi
  // Minh + Tan Uyen + Binh Co) moi bo huyen de thanh dia chi moi 2 cap.
  const oldTripleValid = !!(
    repaired.province &&
    repaired.district &&
    repaired.ward &&
    canonicalDistrictName(repaired.province, repaired.district) &&
    canonicalWardName(repaired.province, repaired.ward) &&
    wardBelongsToDistrict(repaired.province, repaired.district, repaired.ward)
  );
  if (oldTripleValid) {
    return {
      era: "old",
      addressVersion: 0,
      state: repaired.province,
      city: repaired.district,
      district: repaired.ward,
      detail: detailStructured,
      originalAddress: repaired.originalAddress,
    };
  }
  if (
    newProvinceCode &&
    repaired.ward &&
    findNewWard(newProvinceCode, repaired.ward)
  ) {
    return {
      era: "new",
      addressVersion: 2,
      state: repaired.province,
      city: "",
      district: repaired.ward,
      detail: detailStructured,
      originalAddress: repaired.originalAddress,
    };
  }
  if (repaired.province && repaired.district && (detailStructured || repaired.ward)) {
    return {
      era: "old",
      addressVersion: 0,
      state: repaired.province,
      city: repaired.district,
      district: repaired.ward || "",
      detail: detailStructured,
      originalAddress: repaired.originalAddress,
    };
  }
  // Province + old ward without district, or province + district +
  // street detail without ward: do not block here. SPX conversion/fuzzy
  // on the complete original address decides, with same-district /
  // same-province cross-checks before any waybill is created.
  if (repaired.province && repaired.ward && !repaired.district) {
    return {
      era: "old",
      addressVersion: 0,
      state: repaired.province,
      city: "",
      district: repaired.ward,
      detail: detailStructured,
      originalAddress: repaired.originalAddress,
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
      era: "new",
      addressVersion: 2,
      state: parsed.province,
      city: "",
      district: parsed.ward,
      detail: [parsed.hamlet, (parsed.detail || "").trim()]
        .filter(Boolean)
        .join(", "),
      originalAddress: parsed.addressText || parsed.fullText || text.trim(),
    };
  }
  const district =
    parsed.district || (parsed.ward ? districtOfWard(parsed.province, parsed.ward) : null);
  const detail = [parsed.hamlet, (parsed.detail || "").trim()].filter(Boolean).join(", ");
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
    era: "old",
    addressVersion: 0,
    state: parsed.province,
    city: district,
    district: parsed.ward || "",
    // Hamlet (thon/xom/ap) phai len nhan van don: bo tach tach rieng
    // hamlet khoi detail nen ghep lai o day.
    detail: [parsed.hamlet, detail].filter(Boolean).join(", "),
    originalAddress: parsed.addressText || parsed.fullText || text.trim(),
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
  // Same repaired structured/raw resolution as the strict SPX gate.
  if (resolveCarrierAddress(order)) return true;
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
  if (!items.some((it: any) => Number.isInteger(Number(it.quantity)) && Number(it.quantity) > 0)) missing.push("products");
  return {
    ok: missing.length === 0,
    missing,
    missingLabels: missing.map((m) => CARRIER_MISSING_LABELS[m]),
  };
}
