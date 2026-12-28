// Chuyen dia chi cu (tinh/huyen/xa truoc 01/07/2025) sang dia chi moi
// 2 cap (tinh/xa) truoc khi gui SPX. SPX fuzzy_search khong giu ngu canh
// huyen/tinh cu: "Xa Long Thanh, Huyen Phung Hiep, Hau Giang" bi no chon
// thanh "Xa Long Thanh, An Giang" (xa trung ten con ton tai), trong khi
// dia chi moi dung la "Xa Thanh Hoa, Thanh pho Can Tho".
//
// Du lieu: vietnamAddressLegacyMap.json rut gon tu bang doi chieu xa cu ->
// xa moi cua Dorabot (dorabot.io/dia-chi/sap-nhap), chep tu nghi quyet
// UBTVQH, giay phep CC BY 4.0, phien ban 2026-11-08. Chi giu cac xa cu
// chuyen tron sang mot xa moi (unique); xa cu bi chia cho nhieu xa moi
// nam trong split va bi chan thay vi doan.
import legacyMap from "./vietnamAddressLegacyMap.json";
import { normalizeVietnamese } from "./vietnamAddressGazetteer";
import {
  findNewWard,
  newProvinceCodeFromDisplay,
  newProvinceFullNameFromCode,
} from "./vietnamAddressGazetteerNew";

type LegacyRow = [string, string, string, string, string];
type SplitRow = [string, string, string];

// Legacy-map keys use hyphens in a few names ("phan rang-thap cham")
// while entered addresses write spaces ("Phan Rang - Thap Cham").
// Normalize keys once so both spellings match.
const legacyKey = (v: string) => v.replace(/[-\u2013\u2014]+/g, " ").replace(/\s+/g, " ").trim();
const UNIQUE: LegacyRow[] = (
  legacyMap as unknown as { unique: LegacyRow[] }
).unique.map((r) => [legacyKey(r[0]), legacyKey(r[1]), legacyKey(r[2]), r[3], r[4]]);
const SPLIT: SplitRow[] = (
  legacyMap as unknown as { split: SplitRow[] }
).split.map((r) => [legacyKey(r[0]), legacyKey(r[1]), legacyKey(r[2])]);

// Districts created by the interim 01/2025 rearrangement exist in the
// address picker but not as keys in the legacy map, which still records
// their wards under the predecessor district:
// - Hue became a centrally-run city with Quan Phu Xuan + Quan Thuan Hoa;
//   the map records every old Hue-city ward under "thuan hoa".
// - Thi xa Chu was split out of Huyen Luc Ngan (Bac Giang); the map
//   records its wards under "luc ngan".
// Map the entered interim district back to the map key, scoped by
// province (old or new name), so the exact ward lookup still decides.
const INTERIM_DISTRICT_ALIASES: Record<string, string> = {
  "hue|phu xuan": "thuan hoa",
  "bac giang|chu": "luc ngan",
  "bac ninh|chu": "luc ngan",
};

function legacyDistrictKey(provinceBare: string, districtBare: string): string {
  return INTERIM_DISTRICT_ALIASES[`${provinceBare}|${districtBare}`] || districtBare;
}

// The reduced legacy map records split wards only by their old key, so
// splitLegacyAddressCandidates used to infer candidates from other
// wards in the same old district. That inference is wrong when the old
// district's unique rows are sparse: Dai Ang (Thanh Tri, Ha Noi) split
// into Ngoc Hoi + Thuong Tin (Resolution 1656/NQ-UBTVQH15, clauses 55
// and 57), but the district-derived list was Ngoc Hoi + Nam Phu, and
// SPX fuzzy search maps the old district name itself to the new
// commune "Xa Thanh Tri". Record proven split targets explicitly when
// they are known; detail phrases below are the residential villages of
// Dai Ang, all of which belong to Ngoc Hoi, plus "Doi 9" in Thon Dai
// Ang. A bare split-ward address with no such detail still blocks.
const SPLIT_TARGET_OVERRIDES: Record<
  string,
  {
    targets: Array<{ province: string; ward: string }>;
    detailRoutes: Array<{ phrases: string[]; province: string; ward: string }>;
  }
> = {
  "ha noi|thanh tri|dai ang": {
    targets: [
      { province: "Thành phố Hà Nội", ward: "Xã Ngọc Hồi" },
      { province: "Thành phố Hà Nội", ward: "Xã Thường Tín" },
    ],
    detailRoutes: [
      {
        phrases: [
          "thon dai ang",
          "thon nguyet ang",
          "thon vinh thinh",
          "thon vinh trung",
          "doi 9",
        ],
        province: "Thành phố Hà Nội",
        ward: "Xã Ngọc Hồi",
      },
    ],
  },
  // Phuong Cong Hoa (Thanh pho Chi Linh, Hai Duong) was split by
  // Resolution 1669/NQ-UBTVQH15: one part joined Sao Do/Van An/Chi
  // Minh/Thai Hoc into Phuong Chu Van An (clause 34), the remainder
  // joined Le Loi/Hung Dao into Phuong Tran Hung Dao (clause 36).
  // District-derived candidates listed all six new Chi Linh wards, and
  // SPX fuzzy search traps on the old names themselves: the full old
  // address resolves to "Phuong Hai Duong" (old province name is now a
  // ward) and the new-province variant to "Phuong Chi Linh" (old
  // district name is now a ward) -- order 0169, 27/12/2026. Ngo 48
  // Duong Con Son is proven Tran Hung Dao (business registration for
  // So 6 Ngo 48 Duong Con Son lists Phuong Tran Hung Dao, Hai Phong).
  "hai duong|chi linh|cong hoa": {
    targets: [
      { province: "Thành phố Hải Phòng", ward: "Phường Chu Văn An" },
      { province: "Thành phố Hải Phòng", ward: "Phường Trần Hưng Đạo" },
    ],
    detailRoutes: [
      {
        phrases: ["ngo 48 duong con son"],
        province: "Thành phố Hải Phòng",
        ward: "Phường Trần Hưng Đạo",
      },
    ],
  },
  // Phuong Phu My (Quan 7, Ho Chi Minh) was split by Resolution
  // 1685/NQ-UBTVQH15: one part joined Phu Thuan into Phuong Phu Thuan
  // (clause 19), the remainder joined Tan Phu (Quan 7) into Phuong Tan
  // My (clause 20). District-derived candidates listed every new Quan 7
  // ward, and SPX fuzzy search traps on the old ward name itself: a new
  // "Phuong Phu My" now exists elsewhere in the merged Ho Chi Minh City,
  // so the full old address resolves there instead of Phu Thuan/Tan My
  // (order 0177, 28/12/2026). Chung cu Duc Khai / Era Town at 15B Duong
  // Nguyen Luong Bang is proven Phuong Tan My (new address published as
  // 15B Nguyen Luong Bang, Phuong Tan My, Thanh pho Ho Chi Minh).
  "ho chi minh|7|phu my": {
    targets: [
      { province: "Thành phố Hồ Chí Minh", ward: "Phường Phú Thuận" },
      { province: "Thành phố Hồ Chí Minh", ward: "Phường Tân Mỹ" },
    ],
    detailRoutes: [
      {
        phrases: [
          "chung cu duc khai",
          "era town",
          "15b duong nguyen luong bang",
          "15b nguyen luong bang",
        ],
        province: "Thành phố Hồ Chí Minh",
        ward: "Phường Tân Mỹ",
      },
    ],
  },
};

function splitTargetOverride(provinceBare: string, districtBare: string, wardBare: string) {
  const exact = SPLIT_TARGET_OVERRIDES[`${provinceBare}|${districtBare}|${wardBare}`];
  if (exact) return exact;
  // Province may already be written with its new name while the
  // district/ward pair is still legacy (e.g. Hai Phong + Chi Linh +
  // Cong Hoa, keyed under old Hai Duong). Accept the override only
  // when exactly one entry matches district+ward and one of its proven
  // targets lies in the entered province.
  const matches = Object.entries(SPLIT_TARGET_OVERRIDES).filter(([key, value]) => {
    const parts = key.split("|");
    return (
      parts[1] === districtBare &&
      parts[2] === wardBare &&
      value.targets.some((t) => bareAddressName(t.province) === provinceBare)
    );
  });
  return matches.length === 1 ? matches[0][1] : null;
}

const TYPE_WORDS = [
  "thanh pho",
  "tinh",
  "quan",
  "huyen",
  "thi xa",
  "thi tran",
  "phuong",
  "xa",
];

export function bareAddressName(name: string): string {
  let n = normalizeVietnamese(name || "")
    .replace(/[-\u2013\u2014]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  n = n.replace(/^tp\.?\s+/, "");
  for (const t of TYPE_WORDS) {
    if (n.startsWith(t + " ")) {
      n = n.slice(t.length + 1);
      break;
    }
  }
  return n.trim();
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

function addressTypeWord(value: string): string {
  const n = normalizeVietnamese(value || "").trim().replace(/^tp\.?\s+/, "thanh pho ");
  for (const t of TYPE_WORDS) if (n === t || n.startsWith(t + " ")) return t;
  return "";
}

export function sameAddressUnitName(a: string, b: string): boolean {
  if (bareAddressName(a) !== bareAddressName(b)) return false;
  const ta = addressTypeWord(a);
  const tb = addressTypeWord(b);
  return !ta || !tb || ta === tb;
}

export interface ConvertedAddress {
  province: string;
  ward: string;
  converted: boolean;
}

export class AmbiguousLegacyAddressError extends Error {
  code = "AMBIGUOUS_LEGACY_ADDRESS";
  constructor(message: string) {
    super(message);
    this.name = "AmbiguousLegacyAddressError";
  }
}

function ambiguous(province: string, district: string, ward: string): never {
  throw new AmbiguousLegacyAddressError(
    `Địa chỉ cũ "${[ward, district, province].filter(Boolean).join(", ")}" thuộc xã/phường cũ bị chia cho nhiều xã/phường mới nên app không tự đoán tuyến SPX. Hãy sửa đơn sang địa chỉ mới 2 cấp rồi đẩy lại.`
  );
}

function contradictoryDistrict(province: string, district: string, ward: string): never {
  throw new AmbiguousLegacyAddressError(
    `Địa chỉ "${[ward, district, province].filter(Boolean).join(", ")}" có quận/huyện không khớp với xã/phường và tỉnh đã nhập nên app không tự đoán tuyến SPX. Hãy kiểm tra lại quận/huyện, hoặc sửa đơn sang địa chỉ mới 2 cấp (tỉnh + xã/phường, bỏ quận/huyện) rồi đẩy lại.`
  );
}

/**
 * Chuyen dia chi cu sang moi, giu nguyen ngu canh tinh + huyen + xa.
 * - Co huyen: tra dung khoa tinh cu + huyen cu + xa cu.
 * - Chi co xa + tinh cu: chi nhan khi moi xa trung ten trong tinh cu
 *   deu chuyen ve cung mot xa moi.
 * - Da la dia chi moi (xa ton tai trong tinh moi): giu nguyen.
 * - Xa cu bi chia: throw AmbiguousLegacyAddressError (chan day don).
 * Tra null khi khong nhan ra dia chi trong bang doi chieu.
 */
export function convertLegacyAddress(input: {
  province: string;
  district?: string;
  ward: string;
}): ConvertedAddress | null {
  const province = (input.province || "").trim();
  const district = (input.district || "").trim();
  const ward = (input.ward || "").trim();
  if (!province || !ward) return null;

  const p = bareAddressName(province);
  const d = legacyDistrictKey(p, bareAddressName(district));
  const w = bareAddressName(ward);

  if (d) {
    const exact = UNIQUE.filter((r) => r[0] === p && r[1] === d && r[2] === w);
    const targets = new Set(exact.map((r) => `${r[3]}|${r[4]}`));
    if (targets.size === 1) {
      return { province: exact[0][3], ward: exact[0][4], converted: true };
    }
    if (targets.size > 1 || SPLIT.some((r) => r[0] === p && r[1] === d && r[2] === w)) {
      ambiguous(province, district, ward);
    }
    // District is the predecessor district of an already-new ward
    // (e.g. "Thanh pho Ho Chi Minh + Tan Uyen + Binh Co", or the same
    // ward written under its old province). Only accept when the legacy
    // map proves this district contained a ward that became exactly
    // this new ward in exactly this province.
    const predecessor = UNIQUE.filter(
      (r) =>
        r[1] === d &&
        bareAddressName(r[4]) === w &&
        (bareAddressName(r[3]) === p || r[0] === p)
    );
    const predecessorTargets = new Set(predecessor.map((r) => `${r[3]}|${r[4]}`));
    if (predecessorTargets.size === 1) {
      return {
        province: predecessor[0][3],
        ward: predecessor[0][4],
        converted: bareAddressName(predecessor[0][3]) !== p,
      };
    }
    // Province already written with its new name while district+ward
    // are still the old pair (e.g. "Hai Phong + Nam Sach + Nam Chinh"):
    // accept only when the legacy map proves that exact old
    // district+ward became a ward of this new province.
    const oldPairInNewProvince = UNIQUE.filter(
      (r) => r[1] === d && r[2] === w && bareAddressName(r[3]) === p
    );
    const oldPairTargets = new Set(oldPairInNewProvince.map((r) => `${r[3]}|${r[4]}`));
    if (oldPairTargets.size === 1) {
      return {
        province: oldPairInNewProvince[0][3],
        ward: oldPairInNewProvince[0][4],
        converted: true,
      };
    }
    // A district was supplied but matches neither the legacy
    // province+district+ward key nor a proven predecessor. Never fall
    // through to the district-less lookups below: that would silently
    // ignore a contradictory district (and could route a split ward
    // through a same-named ward in another district).
    contradictoryDistrict(province, district, ward);
  }

  // Dia chi da theo dia gioi moi: xa ton tai dung trong tinh moi.
  // Chuan hoa ten tinh/xa theo bang dia gioi: picker luu "TP. Ho Chi
  // Minh" nhung SPX chi nhan "Thanh pho Ho Chi Minh" o batch_check.
  const newProvinceCode = newProvinceCodeFromDisplay(province);
  const newWard = newProvinceCode ? findNewWard(newProvinceCode, ward) : null;
  if (newProvinceCode && newWard) {
    return {
      province: newProvinceFullNameFromCode(newProvinceCode) || province,
      ward: newWard.name,
      converted: false,
    };
  }

  // Chi co xa + tinh cu (khong huyen): gom moi ung vien trong tinh cu.
  const byOldProvince = UNIQUE.filter((r) => r[0] === p && r[2] === w);
  const oldTargets = new Set(byOldProvince.map((r) => `${r[3]}|${r[4]}`));
  if (oldTargets.size === 1 && !SPLIT.some((r) => r[0] === p && r[2] === w)) {
    return {
      province: byOldProvince[0][3],
      ward: byOldProvince[0][4],
      converted: true,
    };
  }
  if (oldTargets.size > 1 || SPLIT.some((r) => r[0] === p && r[2] === w)) {
    ambiguous(province, district, ward);
  }

  // Tinh da ghi theo ten moi nhung xa van ten cu (vd Can Tho + Long Thanh):
  // chi nhan khi trong tinh moi chi co mot xa cu trung ten chuyen ve.
  const byNewProvince = UNIQUE.filter(
    (r) => bareAddressName(r[3]) === p && r[2] === w
  );
  const newTargets = new Set(byNewProvince.map((r) => `${r[3]}|${r[4]}`));
  if (newTargets.size === 1) {
    return {
      province: byNewProvince[0][3],
      ward: byNewProvince[0][4],
      converted: true,
    };
  }
  if (newTargets.size > 1) ambiguous(province, district, ward);

  return null;
}

/**
 * Kiem tra dia chi SPX phan giai co khop dia chi mong doi khong.
 * Lech tinh hoac xa thi throw de chan tao van don sai tuyen.
 */
export function assertSpxResolvedAddressMatches(
  expected: { province: string; ward: string },
  resolved: { state: string; city: string }
): void {
  const provinceOk = sameAddressUnitName(expected.province, resolved.state);
  const wardOk = sameAddressUnitName(expected.ward, resolved.city);
  if (!provinceOk || !wardOk) {
    throw new Error(
      `SPX phân giải địa chỉ lệch tuyến: địa chỉ đúng là "${expected.ward}, ${expected.province}" nhưng SPX trả "${resolved.city}, ${resolved.state}". App đã chặn đẩy đơn để tránh sai tuyến; hãy kiểm tra lại địa chỉ rồi thử lại.`
    );
  }
}

/**
 * Candidate new wards for a legacy ward that was split across several
 * new wards. The split table only records the old key, so candidates are
 * the proven new-ward targets of other legacy wards in the same old
 * district. This is only a route allow-list: the street detail still has
 * to be resolved by SPX fuzzy search before one candidate is accepted.
 */
export function splitLegacyAddressCandidates(input: {
  province: string;
  district?: string;
  ward: string;
}): ConvertedAddress[] | null {
  const province = (input.province || "").trim();
  const district = (input.district || "").trim();
  const ward = (input.ward || "").trim();
  if (!province || !district || !ward) return null;
  const p = bareAddressName(province);
  const d = legacyDistrictKey(p, bareAddressName(district));
  const w = bareAddressName(ward);
  const splitRows = SPLIT.filter((r) => {
    if (r[1] !== d || r[2] !== w) return false;
    if (r[0] === p) return true;
    // Province may already be written with its new name while the
    // district/ward pair is still legacy.
    return UNIQUE.some(
      (u) => u[0] === r[0] && u[1] === d && bareAddressName(u[3]) === p
    );
  });
  if (splitRows.length === 0) return null;
  const override = splitTargetOverride(p, d, w);
  if (override) {
    return override.targets.map((t) => ({ ...t, converted: true }));
  }
  const oldProvinces = new Set(splitRows.map((r) => r[0]));
  const byTarget = new Map<string, ConvertedAddress>();
  for (const r of UNIQUE) {
    if (!oldProvinces.has(r[0]) || r[1] !== d) continue;
    if (r[0] !== p && bareAddressName(r[3]) !== p) continue;
    byTarget.set(`${r[3]}|${r[4]}`, {
      province: r[3],
      ward: r[4],
      converted: true,
    });
  }
  const candidates = [...byTarget.values()];
  return candidates.length > 0 ? candidates : null;
}

/**
 * Proven route for a split legacy ward when the entered detail itself
 * identifies the residential part (village/team) that belongs to one
 * split target. This is needed when SPX fuzzy search cannot be trusted
 * for the split ward: for Dai Ang it returns the new commune named
 * after the old district (Thanh Tri) instead of Ngoc Hoi/Thuong Tin.
 * Returns null without explicit detail evidence; never guesses from
 * the split ward name alone.
 */
export function splitLegacyAddressDetailRoute(input: {
  province: string;
  district?: string;
  ward: string;
  detail?: string;
  originalAddress?: string;
}): ConvertedAddress | null {
  const province = (input.province || "").trim();
  const district = (input.district || "").trim();
  const ward = (input.ward || "").trim();
  if (!province || !district || !ward) return null;
  const p = bareAddressName(province);
  const d = legacyDistrictKey(p, bareAddressName(district));
  const w = bareAddressName(ward);
  if (
    !SPLIT.some(
      (r) =>
        r[1] === d &&
        r[2] === w &&
        (r[0] === p ||
          UNIQUE.some(
            (u) => u[0] === r[0] && u[1] === d && bareAddressName(u[3]) === p
          ))
    )
  ) {
    return null;
  }
  const override = splitTargetOverride(p, d, w);
  if (!override) return null;
  const evidence = [input.detail || "", input.originalAddress || ""].join(", ");
  for (const route of override.detailRoutes) {
    if (route.phrases.some((phrase) => tokenContainsAddressPhrase(evidence, phrase))) {
      return { province: route.province, ward: route.ward, converted: true };
    }
  }
  return null;
}

/**
 * Every proven new-ward route target inside one legacy district. Used as
 * an allow-list when the split/legacy tables cannot choose a ward from
 * the split fields alone (truncated ward, unknown ward spelling, split
 * ward): SPX fuzzy-searches the complete entered address like spx.vn,
 * and only a result inside this same old district may be accepted.
 */
export function legacyDistrictRouteCandidates(input: {
  province: string;
  district?: string;
  ward?: string;
}): ConvertedAddress[] | null {
  const province = (input.province || "").trim();
  const district = (input.district || "").trim();
  const ward = (input.ward || "").trim();
  if (!province) return null;
  const p = bareAddressName(province);
  const d = legacyDistrictKey(p, bareAddressName(district));
  const w = bareAddressName(ward);
  const byTarget = new Map<string, ConvertedAddress>();
  for (const r of UNIQUE) {
    const provinceMatches = r[0] === p || bareAddressName(r[3]) === p;
    if (!provinceMatches) continue;
    if (d && r[1] !== d) continue;
    if (!d && w && r[2] !== w) continue;
    byTarget.set(`${r[3]}|${r[4]}`, {
      province: r[3],
      ward: r[4],
      converted: true,
    });
  }
  const candidates = [...byTarget.values()];
  return candidates.length > 0 ? candidates : null;
}

export function legacyProvinceWardCandidates(input: {
  province: string;
  ward: string;
}): ConvertedAddress[] | null {
  return legacyDistrictRouteCandidates({
    province: input.province,
    ward: input.ward,
  });
}

export function expectedNewProvincesForLegacyProvince(province: string): string[] {
  const p = bareAddressName(province || "");
  if (!p) return [];
  const out = new Set<string>();
  for (const r of UNIQUE) {
    if (r[0] === p || bareAddressName(r[3]) === p) out.add(r[3]);
  }
  return [...out];
}

/**
 * Accept an SPX fuzzy result for a split legacy ward only when:
 * - the resolved province/ward is one of the proven candidates from the
 *   same old district (never a same-named ward in another district), and
 * - SPX's detailed address still contains the legacy ward phrase, proving
 *   it parsed the full old address rather than guessing from the ward name.
 */
export function matchSplitLegacyAddressCandidate(
  candidates: ConvertedAddress[],
  resolved: { province: string; ward: string; detailedAddress: string },
  legacyWard: string
): ConvertedAddress | null {
  const candidate = candidates.find(
    (c) =>
      sameAddressUnitName(c.province, resolved.province) &&
      sameAddressUnitName(c.ward, resolved.ward)
  );
  if (!candidate) return null;
  const legacyPhrase = (legacyWard || "").trim();
  const legacyBare = bareAddressName(legacyWard || "");
  const detailed = resolved.detailedAddress || "";
  if (
    !legacyPhrase ||
    (!tokenContainsAddressPhrase(detailed, legacyPhrase) &&
      !(
        legacyBare.length >= 3 &&
        !/^\d+$/.test(legacyBare) &&
        tokenContainsAddressPhrase(detailed, legacyBare)
      ))
  ) {
    return null;
  }
  return candidate;
}
