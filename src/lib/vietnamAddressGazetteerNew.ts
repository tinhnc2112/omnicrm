// Bang dia gioi MOI (sau sap nhap 01/07/2025, Nghi quyet 202/2025/QH15):
// 34 tinh/thanh pho, 3.321 phuong/xa/dac khu, KHONG con cap huyen —
// phuong/xa tro thang toi ma tinh. Cung dinh dang {p, d, w} nhu file cu
// nhung d = [] va w = [ma, maTinh, ten].
//
// Nguon: vietnamAddressDataNew.json (goi vietnam-provinces 2026.2.3,
// so lieu Tong cuc Thong ke) — KHONG sua file du lieu nay.
// Chi dung cho picker dia chi o che do "Moi"; che do "Cu" van dung
// vietnamAddressGazetteer.ts (bang cu 63 tinh / 696 huyen / 10.051 xa).
import newData from "./vietnamAddressDataNew.json";
import { normalizeVietnamese } from "./vietnamAddressGazetteer";
import type { GazUnit } from "./vietnamAddressGazetteer";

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

// Ten tinh hien thi kieu bo tach ("TP. Ha Noi", "Ninh Binh") tu ten
// trong bang ("Thanh pho Ha Noi", "Tinh Ninh Binh") — giong ham
// displayProvince ben bang cu de 2 che do hien thi nhat quan.
function displayProvince(gazName: string): string {
  const m = gazName.match(/^(Thành phố|Tỉnh)\s+(.*)$/);
  if (!m) return gazName;
  return m[1] === "Thành phố" ? "TP. " + m[2] : m[2];
}

interface NewUnit {
  code: number;
  parent: number;
  name: string;
  bare: string;
}

const provinces: NewUnit[] = (
  newData as unknown as { p: Array<[number, string]> }
).p.map(([code, name]) => ({ code, parent: 0, name, bare: bareOfName(name) }));

const wards: NewUnit[] = (
  newData as unknown as { w: Array<[number, number, string]> }
).w.map(([code, parent, name]) => ({ code, parent, name, bare: bareOfName(name) }));

const wardsByProvince = new Map<number, NewUnit[]>();
for (const w of wards) {
  const list = wardsByProvince.get(w.parent) || [];
  list.push(w);
  wardsByProvince.set(w.parent, list);
}

// Tat ca tinh/thanh pho moi (ten hien thi kieu bo tach).
export function listNewProvinces(): GazUnit[] {
  return provinces.map((p) => ({ code: p.code, name: displayProvince(p.name) }));
}

// Tat ca phuong/xa/dac khu cua mot tinh/thanh pho moi (theo ma tinh) —
// KHONG qua cap huyen vi cap huyen da bi bai bo.
export function listNewWardsByProvince(provinceCode: number): GazUnit[] {
  return (wardsByProvince.get(provinceCode) || []).map((w) => ({
    code: w.code,
    name: w.name,
  }));
}

// Tu ten tinh hien thi ("TP. Ha Noi", "Ninh Binh") ra ma tinh moi.
export function newProvinceCodeFromDisplay(display: string): number | null {
  const bare = bareOfName(display);
  if (!bare) return null;
  const hit = provinces.find((p) => p.bare === bare);
  return hit ? hit.code : null;
}

// Ten tinh hien thi moi tu ma tinh (vd 37 -> "Ninh Binh").
export function newProvinceDisplayFromCode(code: number): string | null {
  const hit = provinces.find((p) => p.code === code);
  return hit ? displayProvince(hit.name) : null;
}

// Ten tinh moi day du theo bang dia gioi (vd "Thanh pho Ho Chi Minh").
// Picker hien thi dang rut gon "TP. Ho Chi Minh", nhung SPX batch_check
// tu choi dang viet tat nay ("location not found"); payload SPX phai dung
// ten day du.
export function newProvinceFullNameFromCode(code: number): string | null {
  const hit = provinces.find((p) => p.code === code);
  return hit ? hit.name : null;
}

// Tim phuong/xa trong tinh moi theo ten hien thi (khong dau cung khop).
// Chi nhan khi cac ket qua trung ten tran deu co cung ten hien thi.
export function findNewWard(provinceCode: number, wardDisplay: string): GazUnit | null {
  const bare = bareOfName(wardDisplay);
  if (!bare) return null;
  const hits = (wardsByProvince.get(provinceCode) || []).filter((w) => w.bare === bare);
  const names = new Set(hits.map((h) => h.name));
  if (names.size !== 1) return null;
  return { code: hits[0].code, name: [...names][0] };
}

// Cac tinh/thanh pho moi co mot phuong/xa trung ten tran nay — dung de
// phan giai tinh cu bi chia doi (Tien Giang) o cap xa: xa nao thuoc
// tinh moi nao thi tinh moi la tinh do.
export function newProvincesContainingWard(wardDisplay: string): GazUnit[] {
  const bare = bareOfName(wardDisplay);
  if (!bare) return [];
  const codes = new Set<number>();
  for (const w of wards) {
    if (w.bare === bare) codes.add(w.parent);
  }
  return [...codes]
    .map((c) => ({ code: c, name: newProvinceDisplayFromCode(c) || "" }))
    .filter((x) => x.name);
}
