// Bang dia gioi hanh chinh Viet Nam de doi chieu dia chi khach gui thay
// vi chi doan bang mau chu.
//
// Nguon: goi vietnam-provinces, nhanh legacy (so lieu Tong cuc Thong ke,
// truoc sap nhap 07/2025) — vi khach van viet theo ten cu (tinh cu, huyen,
// xa cu). Gom 63 tinh, 696 huyen/quan, 10.051 phuong/xa.
// Dinh dang: p = [ma, ten], d = [ma, maTinh, ten], w = [ma, maHuyen, ten].
// Ten da kem loai don vi (vi du "Quan Dong Da", "Xa Tan Trach").
//
// Cach dung: chi can ten hien thi, khong can ma. Khi khach viet tat,
// viet khong dau hoac sai dau, ta chuan hoa roi so khop ten tran
// (khong dau, viet thuong) trong pham vi tinh da xac dinh.

import gazData from "./vietnamAddressData.json";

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

// Ha ve chu thuong khong dau, GIU NGUYEN DO DAI (de chi so van khop
// voi ban goc khi cat chuoi).
export function normalizeVietnamese(s: string): string {
  return s
    .toLowerCase()
    .split("")
    .map((ch) => ACCENT_MAP[ch] ?? ch)
    .join("");
}

interface Unit {
  code: number;
  parent: number;
  name: string;
  bare: string; // ten tran da chuan hoa, khong kem loai don vi
}

const TYPE_WORDS = ["thanh pho", "tinh", "quan", "huyen", "thi xa", "thi tran", "phuong", "xa"];

function bareOfName(name: string): string {
  let n = normalizeVietnamese(name).trim();
  n = n.replace(/^tp\.?\s+/, "");
  for (const t of TYPE_WORDS) {
    if (n.startsWith(t + " ")) {
      n = n.slice(t.length + 1);
      break;
    }
  }
  return n.trim();
}

function typeOfName(name: string): string {
  const n = normalizeVietnamese(name || "").trim().replace(/^tp\.?\s+/, "thanh pho ");
  for (const t of TYPE_WORDS) if (n === t || n.startsWith(t + " ")) return t;
  return "";
}

function filterByExplicitType<T extends Unit>(hits: T[], input: string): T[] {
  const type = typeOfName(input);
  return type ? hits.filter((h) => typeOfName(h.name) === type) : hits;
}

function buildUnits(
  rows: Array<[number, number, string] | [number, string]>,
  hasParent: boolean
): Unit[] {
  return (rows as Array<[number, number, string]>).map((r) => {
    const code = r[0];
    const parent = hasParent ? r[1] : 0;
    const name = hasParent ? (r[2] as string) : (r[1] as unknown as string);
    return { code, parent, name, bare: bareOfName(name) };
  });
}

const provinces: Unit[] = buildUnits(
  (gazData as unknown as { p: Array<[number, string]> }).p as unknown as Array<[number, number, string]>,
  false
);
const districts: Unit[] = buildUnits((gazData as unknown as { d: Array<[number, number, string]> }).d, true);
const wards: Unit[] = buildUnits((gazData as unknown as { w: Array<[number, number, string]> }).w, true);

const districtsByProvince = new Map<number, Unit[]>();
for (const d of districts) {
  const list = districtsByProvince.get(d.parent) || [];
  list.push(d);
  districtsByProvince.set(d.parent, list);
}
const wardsByProvince = new Map<number, Unit[]>();
const districtCodeByCode = new Map<number, Unit>();
for (const d of districts) districtCodeByCode.set(d.code, d);
for (const w of wards) {
  const dist = districtCodeByCode.get(w.parent);
  if (!dist) continue;
  const list = wardsByProvince.get(dist.parent) || [];
  list.push(w);
  wardsByProvince.set(dist.parent, list);
}

// --- Liet ke don vi hanh chinh cho dropdown chon dia chi (man hinh mobile) ---
// Chi them ham moi, khong doi ham cu. Phuong/xa gom theo huyen (ma huyen),
// khac voi wardsByProvince o tren (gom theo tinh, dung cho bo tach).
const wardsByDistrict = new Map<number, Unit[]>();
for (const w of wards) {
  const list = wardsByDistrict.get(w.parent) || [];
  list.push(w);
  wardsByDistrict.set(w.parent, list);
}

export interface GazUnit {
  code: number;
  name: string;
}

// Tat ca tinh/thanh (ten hien thi kieu bo tach: "TP. Ha Noi", "An Giang").
export function listProvinces(): GazUnit[] {
  return provinces.map((p) => ({ code: p.code, name: displayProvince(p.name) }));
}

// Tat ca quan/huyen cua mot tinh (theo ma tinh).
export function listDistrictsByProvince(provinceCode: number): GazUnit[] {
  return (districtsByProvince.get(provinceCode) || []).map((d) => ({
    code: d.code,
    name: d.name,
  }));
}

// Tat ca phuong/xa cua mot quan/huyen (theo ma quan/huyen).
export function listWardsByDistrict(districtCode: number): GazUnit[] {
  return (wardsByDistrict.get(districtCode) || []).map((w) => ({
    code: w.code,
    name: w.name,
  }));
}

// Tu ten tinh hien thi cua bo tach ("TP. Ha Noi", "Long An",
// "TP. Ho Chi Minh") ra ma tinh trong bang.
export function provinceCodeFromDisplay(display: string): number | null {
  const bare = bareOfName(display);
  if (!bare) return null;
  for (const p of provinces) {
    if (p.bare === bare) return p.code;
  }
  return null;
}

export interface GazMatch {
  name: string;
  value: string;
  start: number;
  end: number;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const STREET_BEFORE = /(pho|duong|ngo|ngach|hem)\s*$/;

// Tim don vi trong van ban da chuan hoa (ASCII nen \b dung duoc).
// Uu tien ket qua dai nhat, cung do dai thi lay som nhat. Bo qua ket
// qua dung sau ten duong/pho (vi do la ten duong, khong phai phuong/xa),
// vi du "pho Kham Thien" khong duoc tinh la phuong Kham Thien.
function findUnit(units: Unit[], normText: string, typeWords: string[]): GazMatch | null {
  let best: GazMatch | null = null;
  const prefixAlt = typeWords.join("|");
  const namesByBare = new Map<string, Set<string>>();
  for (const u of units) {
    const set = namesByBare.get(u.bare) || new Set<string>();
    set.add(u.name);
    namesByBare.set(u.bare, set);
  }
  for (const u of units) {
    const key = u.bare;
    if (!key || key.length < 2 || /^\d+$/.test(key)) continue;
    const re = new RegExp(`\\b(?:(${prefixAlt})\\s+)?${escapeRegExp(key)}\\b`, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(normText)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      const before = normText.slice(Math.max(0, start - 12), start);
      if (STREET_BEFORE.test(before)) continue;
      // A typed phrase must match that unit type: "xa An" is not
      // "Phuong An". A bare phrase shared by differently typed units is
      // ambiguous and must not be guessed.
      if (m[1] && typeOfName(u.name) !== m[1]) continue;
      if (!m[1] && (namesByBare.get(key)?.size || 0) > 1) continue;
      if (
        !best ||
        m[0].length > best.end - best.start ||
        (m[0].length === best.end - best.start && start < best.start)
      ) {
        best = { name: u.name, value: u.name, start, end };
      }
    }
  }
  return best;
}

// Tim huyen/quan trong tinh (khi bo tach theo mau khong tim duoc).
export function findDistrictInProvince(
  provinceDisplay: string,
  normText: string
): GazMatch | null {
  const code = provinceCodeFromDisplay(provinceDisplay);
  if (!code) return null;
  return findUnit(districtsByProvince.get(code) || [], normText, [
    "quan",
    "huyen",
    "thi xa",
    "thanh pho",
  ]);
}

// Tim phuong/xa trong tinh (khi bo tach theo mau khong tim duoc).
export function findWardInProvince(
  provinceDisplay: string,
  normText: string
): GazMatch | null {
  const code = provinceCodeFromDisplay(provinceDisplay);
  if (!code) return null;
  return findUnit(wardsByProvince.get(code) || [], normText, ["phuong", "xa", "thi tran"]);
}

export function findWardInDistrict(
  provinceDisplay: string,
  districtName: string,
  normText: string
): GazMatch | null {
  const code = provinceCodeFromDisplay(provinceDisplay);
  if (!code || !districtName) return null;
  const districtBare = bareOfName(districtName);
  const districtHits = filterByExplicitType(
    (districtsByProvince.get(code) || []).filter((d) => d.bare === districtBare),
    districtName
  );
  if (districtHits.length !== 1) return null;
  return findUnit(wardsByDistrict.get(districtHits[0].code) || [], normText, [
    "phuong",
    "xa",
    "thi tran",
  ]);
}

// Chuan hoa ten don vi theo bang (khoi phuc dau, chu hoa dung).
// Chi doi khi trong pham vi tinh chi co mot ten hien thi duy nhat
// (tranh doi nham khi trung ten, vi du hai xa Tan Trach cung tinh nhung
// cung ten hien thi thi van doi duoc vi ten giong nhau).
export function canonicalDistrictName(provinceDisplay: string, name: string): string | null {
  const code = provinceCodeFromDisplay(provinceDisplay);
  if (!code) return null;
  const bare = bareOfName(name);
  const hits = filterByExplicitType(
    (districtsByProvince.get(code) || []).filter((d) => d.bare === bare),
    name
  );
  const names = new Set(hits.map((h) => h.name));
  return names.size === 1 ? [...names][0] : null;
}

export function canonicalWardName(provinceDisplay: string, name: string): string | null {
  const code = provinceCodeFromDisplay(provinceDisplay);
  if (!code) return null;
  const bare = bareOfName(name);
  const hits = filterByExplicitType(
    (wardsByProvince.get(code) || []).filter((w) => w.bare === bare),
    name
  );
  const names = new Set(hits.map((h) => h.name));
  return names.size === 1 ? [...names][0] : null;
}

// Canonical name without a known province. Only accept when there is
// exactly one such unit nationwide; a same-named ward/district elsewhere
// is a different place even when the display name is identical. This
// lets the parser extend "Thi tran Cat" + "Ba" without guessing.
export function canonicalDistrictNameAnyProvince(name: string): string | null {
  const bare = bareOfName(name);
  if (!bare) return null;
  const hits = filterByExplicitType(districts.filter((d) => d.bare === bare), name);
  return hits.length === 1 ? hits[0].name : null;
}

export function canonicalWardNameAnyProvince(name: string): string | null {
  const bare = bareOfName(name);
  if (!bare) return null;
  const hits = filterByExplicitType(wards.filter((w) => w.bare === bare), name);
  return hits.length === 1 ? hits[0].name : null;
}

// Exact parent check in the legacy gazetteer. Same-named wards are common;
// routing code must never accept a ward merely because its name exists
// somewhere else in the province.
export function wardBelongsToDistrict(
  provinceDisplay: string,
  districtName: string,
  wardName: string
): boolean {
  const code = provinceCodeFromDisplay(provinceDisplay);
  if (!code) return false;
  const districtBare = bareOfName(districtName);
  const wardBare = bareOfName(wardName);
  if (!districtBare || !wardBare) return false;
  const districtHits = filterByExplicitType(
    (districtsByProvince.get(code) || []).filter((d) => d.bare === districtBare),
    districtName
  );
  if (districtHits.length !== 1) return false;
  return filterByExplicitType(
    (wardsByDistrict.get(districtHits[0].code) || []).filter((w) => w.bare === wardBare),
    wardName
  ).length > 0;
}

// Huyen/quan chua phuong/xa (theo bang dia gioi). Khach thuong chi ghi
// phuong/xa ma khong ghi quan/huyen — suy ra huyen tu phuong de dia chi
// giao hang du thong tin cho DVVC. Chi nhan khi moi xa/phuong trung ten
// trong tinh deu thuoc cung mot huyen (tranh doan mo khi trung ten).
export function districtOfWard(provinceDisplay: string, wardName: string): string | null {
  const code = provinceCodeFromDisplay(provinceDisplay);
  if (!code) return null;
  const bare = bareOfName(wardName);
  if (!bare) return null;
  const hits = filterByExplicitType(
    (wardsByProvince.get(code) || []).filter((w) => w.bare === bare),
    wardName
  );
  if (hits.length === 0) return null;
  const parents = new Set(hits.map((h) => h.parent));
  if (parents.size !== 1) return null;
  const dist = districtCodeByCode.get([...parents][0]);
  return dist ? dist.name : null;
}

// Ten tinh hien thi kieu bo tach ("TP. Ha Noi", "Long An") tu ten trong
// bang ("Thanh pho Ha Noi", "Tinh Long An").
function displayProvince(gazName: string): string {
  // Cat tien to tren ten GOC (co dau) de giu nguyen dau va chu hoa.
  const m = gazName.match(/^(Thành phố|Tỉnh)\s+(.*)$/);
  if (!m) return gazName;
  return m[1] === "Thành phố" ? "TP. " + m[2] : m[2];
}

// Tim huyen duy nhat tren toan quoc (khi tin nhan khong ghi tinh).
// Chi nhan khi chi co dung mot huyen khop (tranh doan mo khi trung ten).
export function findUniqueDistrictNationwide(
  normText: string
): { match: GazMatch; province: string } | null {
  const matched = new Map<number, GazMatch>();
  const namesByBare = new Map<string, Set<string>>();
  for (const d of districts) {
    const set = namesByBare.get(d.bare) || new Set<string>();
    set.add(d.name);
    namesByBare.set(d.bare, set);
  }
  for (const d of districts) {
    const key = d.bare;
    if (!key || key.length < 2 || /^\d+$/.test(key)) continue;
    const re = new RegExp(
      `\\b(?:(quan|huyen|thi xa|thanh pho)\\s+)?${escapeRegExp(key)}\\b`,
      "g"
    );
    let m: RegExpExecArray | null;
    while ((m = re.exec(normText)) !== null) {
      const start = m.index;
      const before = normText.slice(Math.max(0, start - 12), start);
      if (STREET_BEFORE.test(before)) continue;
      // A typed phrase must match that unit type: "xa An" is not
      // "Phuong An". A bare phrase shared by differently typed units is
      // ambiguous and must not be guessed.
      if (m[1] && typeOfName(d.name) !== m[1]) continue;
      if (!m[1] && (namesByBare.get(key)?.size || 0) > 1) continue;
      const cur = matched.get(d.code);
      if (!cur || m[0].length > cur.end - cur.start) {
        matched.set(d.code, {
          name: d.name,
          value: d.name,
          start,
          end: start + m[0].length,
        });
      }
    }
  }
  if (matched.size !== 1) return null;
  const [[code, match]] = [...matched.entries()];
  const dist = districtCodeByCode.get(code);
  if (!dist) return null;
  const prov = provinces.find((p) => p.code === dist.parent);
  if (!prov) return null;
  return { match, province: displayProvince(prov.name) };
}
