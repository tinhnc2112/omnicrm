// Picker dia chi giao hang: 2 che do dia gioi (Cu truoc 07/2025 / Moi tu
// 07/2025) + o dan dia chi day du tu dong dien cac truong.
//
// - Mac dinh che do CU: khach van ghi theo ten cu (tinh cu, huyen, xa
//   cu). Khi chon tinh cu da sap nhap thi hien ten moi ke ben
//   (vd "Ha Nam → Ninh Binh (moi)").
// - Che do MOI: tinh/thanh -> phuong/xa truc tiep, KHONG co buoc
//   quan/huyen (cap huyen da bai bo).
// - Dan dia chi day du vao o tren roi bam "Tu dien" (hoac roi o): bo
//   tach dia chi se dien cac truong. Neu don vi da tach khong co trong
//   bo dia gioi cua che do dang chon (vd xa cu duoi che do Moi) thi tu
//   chuyen ve che do Cu va hien ten moi da anh xa.
// - Tien Giang (cu) bi chia doi (Dong Thap / Tay Ninh): KHONG doan
//   tinh moi — de trong, ghi chu ro, phan giai theo xa khi co the.
"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { parseVietnameseAddress } from "@/lib/vietnameseAddressParser";
import {
  listProvinces,
  listDistrictsByProvince,
  listWardsByDistrict,
  provinceCodeFromDisplay,
  canonicalDistrictName,
  canonicalWardName,
  districtOfWard,
  normalizeVietnamese,
  type GazUnit,
} from "@/lib/vietnamAddressGazetteer";
import {
  listNewProvinces,
  listNewWardsByProvince,
  newProvinceCodeFromDisplay,
  findNewWard,
} from "@/lib/vietnamAddressGazetteerNew";
import { toNewProvince, OLD_PROVINCE_SPLIT } from "@/lib/vietnamAddressMerger2025";
import { repairStructuredAddressFields } from "@/lib/orderShippingValidation";
import {
  formatAddressCandidateTime,
  type AddressCandidate,
} from "@/lib/addressCandidateTypes";
import {
  EMPTY_ADDRESS,
  buildFullAddress,
  hasAddressPickerValue,
  sameAddressPickerValue,
  type AddressEra,
  type AddressPickerValue,
} from "./addressPickerValue";

export {
  EMPTY_ADDRESS,
  buildFullAddress,
  hasAddressPickerValue,
  sameAddressPickerValue,
};
export type { AddressEra, AddressPickerValue };

export function inferAddressEra(parts?: {
  province?: string;
  district?: string;
  ward?: string;
  era?: AddressEra;
} | null): AddressEra {
  if (parts?.era) return parts.era;
  const province = (parts?.province || "").trim();
  const district = (parts?.district || "").trim();
  const ward = (parts?.ward || "").trim();
  // Có quận/huyện thì chắc chắn là địa giới cũ.
  if (district) return "old";
  if (province && ward) {
    const newCode = newProvinceCodeFromDisplay(province);
    const newWard = newCode ? findNewWard(newCode, ward) : null;
    const oldWard = canonicalWardName(province, ward);
    // Địa chỉ mới lưu tỉnh + phường/xã, không có huyện. Nếu xã khớp
    // bảng mới thì nhận diện là mới kể cả khi tên xã cũng từng có ở cũ.
    if (newWard) return "new";
    if (oldWard) return "old";
  }
  if (province) {
    const oldCode = provinceCodeFromDisplay(province);
    const newCode = newProvinceCodeFromDisplay(province);
    if (newCode && !oldCode) return "new";
    if (oldCode && !newCode) return "old";
  }
  return "old";
}

export function addressPickerValueFromParts(parts?: {
  province?: string;
  district?: string;
  ward?: string;
  detail?: string;
  detailAddress?: string;
  fullAddress?: string;
  customerAddress?: string;
  originalAddress?: string;
  era?: AddressEra;
} | null): AddressPickerValue {
  const repaired = repairStructuredAddressFields({
    province: parts?.province,
    district: parts?.district,
    ward: parts?.ward,
    detail: parts?.detail,
    detailAddress: parts?.detailAddress,
    fullAddress: parts?.originalAddress || parts?.fullAddress,
    customerAddress: parts?.customerAddress,
  });
  const repairedParts = {
    province: repaired.province,
    district: repaired.district,
    ward: repaired.ward,
    era: parts?.era,
  };
  const era = inferAddressEra(repairedParts);
  const rawProvince = repaired.province.trim();
  const rawDistrict = era === "new" ? "" : repaired.district.trim();
  const rawWard = repaired.ward.trim();
  let province = rawProvince;
  let district = rawDistrict;
  let ward = rawWard;
  if (era === "old" && rawProvince) {
    const code = provinceCodeFromDisplay(rawProvince);
    province = listProvinces().find((x) => x.code === code)?.name || rawProvince;
    district = canonicalDistrictName(province, rawDistrict) || rawDistrict;
    ward = canonicalWardName(province, rawWard) || rawWard;
  }
  if (era === "new" && rawProvince) {
    const code = newProvinceCodeFromDisplay(rawProvince);
    province = listNewProvinces().find((x) => x.code === code)?.name || rawProvince;
    ward = (code ? findNewWard(code, rawWard)?.name : null) || rawWard;
  }
  return {
    era,
    province,
    district,
    ward,
    detail: repaired.detail || "",
    originalAddress:
      parts?.originalAddress || parts?.customerAddress || parts?.fullAddress
        ? repaired.originalAddress
        : undefined,
  };
}

const TYPE_WORDS = ["thanh pho", "tinh", "quan", "huyen", "thi xa", "thi tran", "phuong", "xa"];

// Ten tran (khong dau, khong kem loai don vi) de so khop ten hien thi.
function bareOf(display: string): string {
  let n = normalizeVietnamese(display).trim();
  n = n.replace(/^tp\.?\s+/, "");
  for (const t of TYPE_WORDS) {
    if (n.startsWith(t + " ")) {
      n = n.slice(t.length + 1);
      break;
    }
  }
  return n.trim();
}

// Ten hien thi ("TP. Ha Noi", "Ha Nam") -> ten day du trong bang dia
// gioi cu ("Thanh pho Ha Noi", "Tinh Ha Nam") de tra ban do sap nhap.
function displayToFullProvince(display: string): string {
  const t = display.trim();
  if (/^TP\.\s*/i.test(t)) return "Thành phố " + t.replace(/^TP\.\s*/i, "");
  return "Tỉnh " + t;
}

// Ten day du moi ("Tinh Ninh Binh") -> ten hien thi ("Ninh Binh").
function fullToDisplayProvince(full: string): string {
  const m = full.match(/^(Thành phố|Tỉnh)\s+(.*)$/);
  if (!m) return full;
  return m[1] === "Thành phố" ? "TP. " + m[2] : m[2];
}

function matchOption(options: GazUnit[], name: string): GazUnit | null {
  const bare = bareOf(name);
  if (!bare) return null;
  return options.find((o) => bareOf(o.name) === bare) || null;
}

// Neu gia tri hien tai (vd dia chi cu da luu tu truoc) khong co trong
// danh sach thi giu no lai lam lua chon dau tien, khoi mat du lieu.
function withCurrent(options: GazUnit[], current: string): GazUnit[] {
  if (!current) return options;
  if (matchOption(options, current)) return options;
  return [{ code: -1, name: current }, ...options];
}

// Xa cu da biet ten moi sau sap nhap — CHI ghi nhung truong hop da
// kiem chung bang nghi quyet, khong doan them:
// "Xa Tien Thang" (huyen Ly Nhan, tinh Ha Nam) gop voi Phu Phuc + Hoa
// Hau thanh "Xa Nam Ly" (NQ 1674/NQ-UBTVQH15); ten Tien Thang khong
// con ton tai o Ninh Binh moi.
const KNOWN_WARD_SUCCESSORS: Record<string, string> = {
  "ha nam|tien thang": "Xã Nam Lý",
};

const OTHER_VALUE = "__other__";

// Xếp kết quả tìm địa danh để Enter chọn đúng mục đang nổi bật đầu
// danh sách: khớp nguyên tên trước, rồi tên bắt đầu bằng từ khóa,
// rồi mới tới khớp một phần. Chuẩn hóa bỏ dấu để "hồ chí" khớp
// "TP. Hồ Chí Minh".
export function rankAddressOptions(options: GazUnit[], query: string): GazUnit[] {
  const q = normalizeVietnamese(query.trim());
  if (!q) return options;
  const score = (option: GazUnit) => {
    const full = normalizeVietnamese(option.name);
    const bare = bareOf(option.name);
    if (full === q || bare === q) return 0;
    if (bare.startsWith(q)) return 1;
    if (full.startsWith(q)) return 2;
    if (bare.split(" ").some((word) => word.startsWith(q))) return 3;
    if (bare.includes(q)) return 4;
    if (full.includes(q)) return 5;
    return 99;
  };
  return options
    .map((option, index) => ({ option, index, score: score(option) }))
    .filter((x) => x.score < 99)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((x) => x.option);
}


function fillOldAddressValue(
  parsed: { province: string; district: string; ward: string },
  detail: string,
  originalAddress?: string
): { next: AddressPickerValue; note: string | null; wardOther: boolean } {
  const provCode = parsed.province ? provinceCodeFromDisplay(parsed.province) : null;
  if (parsed.province && !provCode) {
    return {
      next: { era: "old", province: "", district: "", ward: "", detail, originalAddress },
      note: `Không tìm thấy tỉnh “${parsed.province}” trong địa giới cũ — kiểm tra lại tên tỉnh.`,
      wardOther: false,
    };
  }
  if (!provCode) {
    const hasAny = parsed.district || parsed.ward;
    return {
      next: {
        era: "old",
        province: "",
        district: parsed.district || "",
        ward: parsed.ward || "",
        detail,
        originalAddress,
      },
      note: hasAny
        ? "Địa chỉ chưa có tỉnh/thành — bổ sung tỉnh để đủ điều kiện đẩy đơn."
        : null,
      wardOther: !!parsed.ward,
    };
  }
  const province =
    listProvinces().find((x) => x.code === provCode)?.name || parsed.province;
  const dists = listDistrictsByProvince(provCode);
  let district = "";
  let ward = "";
  let wardFreeText = false;
  let noteText: string | null = null;
  const distHit = parsed.district ? matchOption(dists, parsed.district) : null;
  if (distHit) {
    district = distHit.name;
    const wardHit = parsed.ward
      ? matchOption(listWardsByDistrict(distHit.code), parsed.ward)
      : null;
    if (wardHit) ward = wardHit.name;
  }
  if (parsed.ward && !ward) {
    // Every district in this province containing a ward of this name.
    const wardDistricts = dists.filter((d) =>
      matchOption(listWardsByDistrict(d.code), parsed.ward)
    );
    if (parsed.district) {
      // A district was entered but the ward is not in it (or the district
      // itself is unknown): keep both exactly as entered and flag the
      // contradiction. Never silently replace the district with the
      // first district that happens to contain a same-named ward.
      district = distHit ? distHit.name : parsed.district;
      ward = parsed.ward;
      wardFreeText = true;
      noteText =
        wardDistricts.length > 0
          ? `“${parsed.ward}” không thuộc “${parsed.district}” trong tỉnh ${province} (địa giới cũ) — đã giữ nguyên cả hai, kiểm tra lại quận/huyện trước khi lưu.`
          : `Không tìm thấy “${parsed.ward}” trong tỉnh ${province} (địa giới cũ) — đã giữ nguyên tên, kiểm tra lại trước khi lưu.`;
    } else if (wardDistricts.length === 1) {
      district = wardDistricts[0].name;
      ward =
        matchOption(listWardsByDistrict(wardDistricts[0].code), parsed.ward)?.name ||
        parsed.ward;
    } else if (wardDistricts.length > 1) {
      // Same-named ward in several districts: do not pick the first.
      ward = parsed.ward;
      wardFreeText = true;
      noteText = `Có nhiều “${parsed.ward}” trong tỉnh ${province} (địa giới cũ) — chọn đúng quận/huyện của khách, app không tự đoán.`;
    } else {
      ward = parsed.ward;
      wardFreeText = true;
      noteText = `Không tìm thấy “${parsed.ward}” trong tỉnh ${province} (địa giới cũ) — đã giữ nguyên tên, kiểm tra lại trước khi lưu.`;
    }
  }
  return {
    next: { era: "old", province, district, ward, detail, originalAddress },
    note: noteText,
    wardOther: wardFreeText,
  };
}

/**
 * Chuyển địa chỉ khách gửi đã tách thành giá trị picker.
 * - Có quận/huyện: giữ địa giới cũ.
 * - Không có quận/huyện nhưng phường/xã khớp địa giới mới của tỉnh:
 *   dùng địa giới mới (vd Xã Nam Sách, TP. Hải Phòng).
 * - Còn lại dùng địa giới cũ và chuẩn hoá tên theo bảng địa giới.
 */
export function addressPickerValueFromParsed(parsed: {
  province?: string;
  district?: string;
  ward?: string;
  detail?: string;
  hamlet?: string;
  addressText?: string;
  fullText?: string;
  originalAddress?: string;
}): AddressPickerValue {
  const detail = [parsed.hamlet, parsed.detail].filter(Boolean).join(", ");
  const province = parsed.province || "";
  const district = parsed.district || "";
  const ward = parsed.ward || "";
  if (province && ward && !district) {
    const newName = toNewProvince(displayToFullProvince(province));
    const newDisplay = newName ? fullToDisplayProvince(newName) : province;
    const newCode = newProvinceCodeFromDisplay(newDisplay);
    const wardHit = newCode ? findNewWard(newCode, ward) : null;
    if (wardHit) {
      return {
        era: "new",
        province: newDisplay,
        district: "",
        ward: wardHit.name,
        detail,
        originalAddress: parsed.originalAddress || parsed.addressText || parsed.fullText,
      };
    }
  }
  return fillOldAddressValue({ province, district, ward }, detail, parsed.originalAddress || parsed.addressText || parsed.fullText).next;
}


// Fallback cho địa chỉ hành chính viết tắt không tiền tố, vd
// "Phú Quới, Long Hồ, Vĩnh Long" hoặc "Nam Sách, Hải Phòng".
// Chỉ khớp nguyên đoạn với bảng địa giới, không đoán theo chuỗi con.
export function addressPickerValueFromAdminSegments(text: string): AddressPickerValue | null {
  const segments = text
    .split(/[,;\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (segments.length < 2) return null;

  const oldProvinces = listProvinces();
  const newProvinces = listNewProvinces();
  let provinceIndex = -1;
  let oldProvince: GazUnit | null = null;
  let newProvince: GazUnit | null = null;
  for (let i = segments.length - 1; i >= 0; i--) {
    const bare = bareOf(segments[i]);
    oldProvince = oldProvinces.find((x) => bareOf(x.name) === bare) || null;
    newProvince = newProvinces.find((x) => bareOf(x.name) === bare) || null;
    if (oldProvince || newProvince) {
      provinceIndex = i;
      break;
    }
  }
  if (provinceIndex < 0) return null;

  let districtIndex = -1;
  let district: GazUnit | null = null;
  if (oldProvince) {
    const districts = listDistrictsByProvince(oldProvince.code);
    for (let i = 0; i < segments.length; i++) {
      if (i === provinceIndex) continue;
      const hit = districts.find((x) => bareOf(x.name) === bareOf(segments[i]));
      if (hit) {
        district = hit;
        districtIndex = i;
        break;
      }
    }
  }

  let wardIndex = -1;
  let ward: GazUnit | null = null;
  let era: AddressEra = district ? "old" : "new";
  if (district) {
    const wards = listWardsByDistrict(district.code);
    for (let i = 0; i < segments.length; i++) {
      if (i === provinceIndex || i === districtIndex) continue;
      const hit = wards.find((x) => bareOf(x.name) === bareOf(segments[i]));
      if (hit) {
        ward = hit;
        wardIndex = i;
        break;
      }
    }
    if (!ward && oldProvince) {
      // Ward segment exists in another district of the province: keep
      // the entered district and ward side by side (contradiction is
      // visible and blocked later) instead of silently moving the ward
      // into the detail text or switching district.
      for (const d of listDistrictsByProvince(oldProvince.code)) {
        if (d.code === district.code) continue;
        const otherWards = listWardsByDistrict(d.code);
        for (let i = 0; i < segments.length; i++) {
          if (i === provinceIndex || i === districtIndex) continue;
          const hit = otherWards.find((x) => bareOf(x.name) === bareOf(segments[i]));
          if (hit) {
            ward = hit;
            wardIndex = i;
            break;
          }
        }
        if (ward) break;
      }
    }
  } else if (newProvince) {
    const wards = listNewWardsByProvince(newProvince.code);
    for (let i = 0; i < segments.length; i++) {
      if (i === provinceIndex) continue;
      const hit = wards.find((x) => bareOf(x.name) === bareOf(segments[i]));
      if (hit) {
        ward = hit;
        wardIndex = i;
        era = "new";
        break;
      }
    }
    if (!ward && oldProvince) {
      // Collect every (district, ward) match for a segment. Only infer
      // the district when the ward name is unique in the province;
      // a same-named ward in several districts must not resolve to the
      // first district.
      const matches: { d: GazUnit; hit: GazUnit; i: number }[] = [];
      for (const d of listDistrictsByProvince(oldProvince.code)) {
        const wards = listWardsByDistrict(d.code);
        for (let i = 0; i < segments.length; i++) {
          if (i === provinceIndex) continue;
          const hit = wards.find((x) => bareOf(x.name) === bareOf(segments[i]));
          if (hit) matches.push({ d, hit, i });
        }
      }
      const matchDistricts = new Set(matches.map((m) => m.d.code));
      if (matches.length > 0 && matchDistricts.size === 1) {
        ward = matches[0].hit;
        wardIndex = matches[0].i;
        district = matches[0].d;
        era = "old";
      } else if (matches.length > 0) {
        // Ambiguous ward: keep the ward name, leave district empty so
        // the user picks it instead of the app guessing the first.
        ward = matches[0].hit;
        wardIndex = matches[0].i;
        era = "old";
      }
    }
  }

  if (!ward && !district) return null;
  const used = new Set([provinceIndex, districtIndex, wardIndex].filter((x) => x >= 0));
  const detail = segments.filter((_, i) => !used.has(i)).join(", ");
  return {
    era,
    province: era === "new" ? newProvince?.name || oldProvince?.name || "" : oldProvince?.name || newProvince?.name || "",
    district: era === "old" ? district?.name || "" : "",
    ward: ward?.name || "",
    detail,
    originalAddress: text.trim(),
  };
}

export function AddressCandidateList({
  candidates,
  selectedFullText,
  selectedCandidateId,
  onSelect,
  loading = false,
  emptyText = "Không phát hiện địa chỉ nào trong tin nhắn của khách",
}: {
  candidates: AddressCandidate[];
  selectedFullText?: string;
  selectedCandidateId?: string;
  onSelect: (candidate: AddressCandidate) => void;
  loading?: boolean;
  emptyText?: string;
}) {
  if (loading) {
    return (
      <div className="rounded-lg border border-[#D2D2D7] bg-white p-3 text-xs text-[#6E6E73]">
        Đang nhận diện địa chỉ khách đã gửi…
      </div>
    );
  }
  if (candidates.length === 0) {
    return (
      <div className="rounded-lg border border-[#D2D2D7] bg-white p-3 text-center text-xs text-[#86868B]">
        {emptyText}
      </div>
    );
  }
  return (
    <div className="max-h-64 overflow-y-auto rounded-lg border border-[#D2D2D7] bg-white shadow-lg divide-y divide-slate-100">
      {candidates.map((c) => {
        const selected =
          (!!selectedCandidateId && selectedCandidateId === c.id) ||
          (!!selectedFullText &&
            selectedFullText.trim().toLowerCase() === c.fullText.trim().toLowerCase());
        const sent = formatAddressCandidateTime(c.sentAt);
        return (
          <button
            key={c.id}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSelect(c)}
            className={`block w-full p-2.5 text-left hover:bg-[#F5F5F7] ${selected ? "bg-[#F5F5F7]" : ""}`}
          >
            <span className="block text-[13px] font-medium text-[#1D1D1F]">
              {c.fullText}
            </span>
            <span className="mt-0.5 block text-xs text-[#6E6E73]">
              {c.sourceLabel}
              {sent ? ` · ${sent}` : ""}
              {selected ? " · Đang dùng" : ""}
            </span>
            <span className="mt-1 flex flex-wrap gap-1">
              {[c.ward, c.district, c.province].filter(Boolean).map((unit) => (
                <span
                  key={unit}
                  className="rounded-full border border-[#D2D2D7] bg-white px-2 py-0.5 text-[11px] text-[#6E6E73]"
                >
                  {unit}
                </span>
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );
}

interface AddressPickerProps {
  value: AddressPickerValue;
  onChange: (v: AddressPickerValue) => void;
  // Goi khi o dan dia chi duoc focus (POS dung de mo danh sach goi y
  // dia chi tu tin nhan).
  onPasteFocus?: () => void;
  // Bấm/focus vào bất kỳ ô nào trong khu vực địa chỉ đều mở gợi ý
  // địa chỉ khách đã gửi (hành vi kiểu Pancake).
  onAddressFocus?: () => void;
  // Mở panel chọn hành chính: cha dùng để đóng gợi ý địa chỉ khách gửi,
  // tránh hai lớp cùng tranh cú bấm.
  onAdminPickerOpen?: () => void;
  // Ban gon cho Chi tiet don hang: o dan 1 dong, cac cap dia gioi nam
  // tren cung mot hang de khong lap/chiem chieu cao nhu form tao don.
  compact?: boolean;
}

export function AddressPicker({ value, onChange, onAddressFocus, onAdminPickerOpen, compact = false }: AddressPickerProps) {
  const [note, setNote] = useState<string | null>(null);
  const [wardOther, setWardOther] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerLevel, setPickerLevel] = useState<"province" | "district" | "ward">("province");
  const [pickerQuery, setPickerQuery] = useState("");
  const instanceId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [detailDraft, setDetailDraft] = useState(value.detail);
  const [adminDraft, setAdminDraft] = useState(() => [value.ward, value.district, value.province].filter(Boolean).join(", "));
  const detailEditingRef = useRef(false);
  const adminEditingRef = useRef(false);

  const oldProvinces = useMemo(() => listProvinces(), []);
  const newProvinces = useMemo(() => listNewProvinces(), []);

  const oldProvinceCode = value.era === "old" ? provinceCodeFromDisplay(value.province) : null;
  const newProvinceCode =
    value.era === "new" ? newProvinceCodeFromDisplay(value.province) : null;

  const districts = useMemo(
    () => (oldProvinceCode ? listDistrictsByProvince(oldProvinceCode) : []),
    [oldProvinceCode]
  );
  const districtCode = useMemo(
    () => matchOption(districts, value.district)?.code ?? null,
    [districts, value.district]
  );
  const oldWards = useMemo(
    () => (districtCode ? listWardsByDistrict(districtCode) : []),
    [districtCode]
  );
  const newWards = useMemo(
    () => (newProvinceCode ? listNewWardsByProvince(newProvinceCode) : []),
    [newProvinceCode]
  );

  // Ten moi da anh xa cua tinh cu dang chon (null neu khong doi ten
  // thi khong hien; null + split thi la Tien Giang — xem ghi chu rieng).
  const mappedNew =
    value.era === "old" && value.province
      ? toNewProvince(displayToFullProvince(value.province))
      : null;
  const splitTargets =
    value.era === "old" && value.province
      ? OLD_PROVINCE_SPLIT[displayToFullProvince(value.province)] || null
      : null;
  const mappedNewDisplay = mappedNew ? fullToDisplayProvince(mappedNew) : null;
  const sameName = mappedNewDisplay === value.province;

  const set = (patch: Partial<AddressPickerValue>) =>
    onChange({
      ...value,
      ...patch,
      originalAddress:
        patch.originalAddress !== undefined ? patch.originalAddress : undefined,
    });

  const adminSummaryOf = (v: AddressPickerValue) =>
    [v.ward, v.district, v.province].filter(Boolean).join(", ");

  useEffect(() => {
    setDetailDraft(value.detail);
  }, [value.detail]);

  useEffect(() => {
    setAdminDraft([value.ward, value.district, value.province].filter(Boolean).join(", "));
  }, [value.ward, value.district, value.province]);

  function looksLikeFullAddress(text: string): boolean {
    const norm = normalizeVietnamese(text);
    return /(^|[\s,;])(xa|phuong|quan|huyen|thi xa|thi tran|tinh|thanh pho|tp\.?)([\s,;]|$)/.test(norm);
  }

  function applyParsedText(
    text: string,
    options: { preserveDetailIfEmpty?: boolean } = {}
  ): boolean {
    const raw = text.trim();
    if (!raw) return false;
    const parsed = parseVietnameseAddress(raw);
    let next =
      parsed && (parsed.province || parsed.district || parsed.ward)
        ? addressPickerValueFromParsed(parsed)
        : null;
    if (!next || !next.province) {
      next = addressPickerValueFromAdminSegments(raw) || next;
    }
    if (!next || (!next.province && !next.district && !next.ward)) {
      setNote("Không tách được tỉnh/thành phố, quận/huyện, phường/xã từ địa chỉ vừa nhập — kiểm tra lại hoặc chọn tay từng cấp.");
      return false;
    }
    if (!next.detail && options.preserveDetailIfEmpty) {
      next.detail = value.detail;
      if (value.detail) {
        next.originalAddress = [value.detail, raw].filter(Boolean).join(", ");
      }
    }
    if (!next.originalAddress) next.originalAddress = parsed?.addressText || raw;
    const successor = parsed
      ? KNOWN_WARD_SUCCESSORS[`${bareOf(parsed.province)}|${bareOf(parsed.ward)}`]
      : undefined;
    setWardOther(
      next.era === "old" &&
        !!next.province &&
        !!next.ward &&
        !canonicalWardName(next.province, next.ward)
    );
    onChange(next);
    setDetailDraft(next.detail);
    setAdminDraft(adminSummaryOf(next));
    setPickerLevel(
      next.province ? (next.era === "old" && !next.district ? "district" : "ward") : "province"
    );
    setNote(
      successor
        ? `“${parsed?.ward}” đã hợp nhất thành “${successor}” ở địa giới mới — đã giữ địa giới cũ theo địa chỉ vừa nhập.`
        : parsed?.province && next.province && parsed.province !== next.province
          ? `Đã nhận diện địa chỉ ${next.era === "new" ? "mới" : "cũ"}: ${adminSummaryOf(next)}.`
          : null
    );
    return true;
  }

  function clearAdminAddress() {
    const next = { ...value, province: "", district: "", ward: "", originalAddress: undefined };
    setWardOther(false);
    setNote(null);
    setAdminDraft("");
    setPickerQuery("");
    setPickerLevel("province");
    onChange(next);
  }

  function openAdminPicker() {
    setPickerLevel(
      value.province ? (value.era === "old" && !value.district ? "district" : "ward") : "province"
    );
    setPickerOpen(true);
    onAdminPickerOpen?.();
  }

  function changeEra(era: AddressEra) {
    setPickerLevel("province");
    setPickerQuery("");
    if (era === value.era) return;
    if (era === "new") {
      if (!value.province) {
        set({ era: "new", province: "", district: "", ward: "" });
        setWardOther(false);
        setNote(null);
        return;
      }
      const newName = toNewProvince(displayToFullProvince(value.province));
      if (!newName) {
        set({ era: "new", province: "", district: "", ward: "" });
        setWardOther(false);
        setNote(
          displayToFullProvince(value.province) in OLD_PROVINCE_SPLIT
            ? `Tỉnh Tiền Giang chia thành ${OLD_PROVINCE_SPLIT[displayToFullProvince(value.province)].join(" và ")} — chọn lại tỉnh theo xã/phường của khách.`
            : `Không xác định được tỉnh mới cho “${value.province}” — chọn lại tỉnh.`
        );
        return;
      }
      const newDisplay = fullToDisplayProvince(newName);
      const newCode = newProvinceCodeFromDisplay(newDisplay);
      const wardHit = newCode && value.ward ? findNewWard(newCode, value.ward) : null;
      set({
        era: "new",
        province: newDisplay,
        district: "",
        ward: wardHit ? wardHit.name : "",
      });
      setWardOther(false);
      if (value.ward && !wardHit) {
        const successor =
          KNOWN_WARD_SUCCESSORS[`${bareOf(value.province)}|${bareOf(value.ward)}`];
        setNote(
          successor
            ? `“${value.ward}” đã hợp nhất thành “${successor}” (${newDisplay} mới).`
            : `“${value.ward}” không còn trong tỉnh ${newDisplay} (mới) — chọn lại xã/phường.`
        );
      } else {
        setNote(value.province !== newDisplay ? `Đã đổi “${value.province}” thành “${newDisplay}” (địa giới mới).` : null);
      }
      return;
    }
    // Ve che do Cu: giu tinh neu ten van co trong bang cu; suy huyen tu
    // xa khi co the (bang cu co districtOfWard), khong suy duoc thi de
    // trong de chon lai.
    const provCode = value.province ? provinceCodeFromDisplay(value.province) : null;
    if (!provCode) {
      set({ era: "old", province: "", district: "", ward: "" });
      setWardOther(false);
      setNote(null);
      return;
    }
    const province = oldProvinces.find((p) => p.code === provCode)?.name || value.province;
    let district = "";
    let ward = value.ward;
    let noteText: string | null = null;
    if (ward) {
      const inferred = districtOfWard(province, ward);
      if (inferred) {
        district = inferred;
      } else {
        // districtOfWard only answers when the ward belongs to exactly
        // one district. If the ward exists in several districts, keep
        // the ward and leave the district empty for the user to pick —
        // never take the first matching district.
        const exists = listDistrictsByProvince(provCode).some((d) =>
          matchOption(listWardsByDistrict(d.code), ward)
        );
        if (exists) {
          noteText = `Có nhiều “${ward}” trong tỉnh ${province} (địa giới cũ) — chọn đúng quận/huyện của khách, app không tự đoán.`;
        } else {
          ward = "";
          noteText = `Không tìm thấy xã/phường đã chọn trong địa giới cũ của tỉnh ${province} — chọn lại xã/phường.`;
        }
      }
    }
    set({ era: "old", province, district, ward });
    setWardOther(false);
    setNote(noteText);
  }

  function changeProvince(name: string) {
    set({ province: name, district: "", ward: "" });
    setWardOther(false);
    setNote(null);
    setPickerQuery("");
    setPickerLevel(value.era === "old" ? "district" : "ward");
  }

  function changeDistrict(name: string) {
    set({ district: name, ward: "" });
    setWardOther(false);
    setPickerQuery("");
    setPickerLevel("ward");
  }

  function changeWard(name: string) {
    if (name === OTHER_VALUE) {
      setWardOther(true);
      set({ ward: "" });
      return;
    }
    setWardOther(false);
    set({ ward: name });
    setPickerQuery("");
    setPickerOpen(false);
  }

  const inputCls = "w-full h-10 px-3 bg-white border border-[#D2D2D7] rounded-lg text-[13px] text-[#1D1D1F] outline-hidden focus:border-[#0071E3]";

  const provinceOptions = withCurrent(
    value.era === "old" ? oldProvinces : newProvinces,
    value.province
  );
  const wardOptions = withCurrent(value.era === "old" ? oldWards : newWards, value.ward);

  const adminSummary = [value.ward, value.district, value.province].filter(Boolean).join(", ");
  const levelOptions =
    pickerLevel === "province"
      ? provinceOptions
      : pickerLevel === "district"
        ? withCurrent(districts, value.district)
        : wardOptions;
  const filteredLevelOptions = rankAddressOptions(levelOptions, pickerQuery);
  const highlightedOption = pickerQuery.trim() ? filteredLevelOptions[0] : undefined;

  function selectLevelOption(option: GazUnit) {
    setNote(null);
    if (pickerLevel === "province") changeProvince(option.name);
    else if (pickerLevel === "district") changeDistrict(option.name);
    else changeWard(option.name);
  }
  const selectedLevelValue =
    pickerLevel === "province" ? value.province : pickerLevel === "district" ? value.district : value.ward;

  return (
    <div className="relative space-y-1.5">
      <input
        type="text"
        aria-label="Số nhà, đường, thôn hoặc xóm"
        value={detailDraft}
        onFocus={() => {
          detailEditingRef.current = true;
          onAddressFocus?.();
        }}
        onChange={(e) => {
          setDetailDraft(e.target.value);
          set({ detail: e.target.value });
        }}
        onPaste={(e) => {
          const text = e.clipboardData.getData("text");
          if (text && applyParsedText(text, { preserveDetailIfEmpty: false })) {
            e.preventDefault();
          }
        }}
        onBlur={() => {
          detailEditingRef.current = false;
          if (looksLikeFullAddress(detailDraft)) {
            applyParsedText(detailDraft, { preserveDetailIfEmpty: false });
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && looksLikeFullAddress(detailDraft)) {
            e.preventDefault();
            applyParsedText(detailDraft, { preserveDetailIfEmpty: false });
          }
        }}
        placeholder="Số nhà, đường, thôn / xóm"
        className={inputCls}
      />

      <div className="relative">
        <input
          type="text"
          aria-label="Tỉnh thành phố, quận huyện, phường xã"
          aria-expanded={pickerOpen}
          value={adminDraft}
          onFocus={() => {
            adminEditingRef.current = true;
            openAdminPicker();
          }}
          onClick={openAdminPicker}
          onChange={(e) => setAdminDraft(e.target.value)}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text");
            if (text && applyParsedText(text, { preserveDetailIfEmpty: true })) {
              e.preventDefault();
            }
          }}
          onBlur={() => {
            adminEditingRef.current = false;
            const text = adminDraft.trim();
            if (!text) {
              if (adminSummary) clearAdminAddress();
              return;
            }
            if (text !== adminSummary && !applyParsedText(text, { preserveDetailIfEmpty: true })) {
              setAdminDraft(adminSummary);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              const text = adminDraft.trim();
              if (!text) clearAdminAddress();
              else if (text !== adminSummary) applyParsedText(text, { preserveDetailIfEmpty: true });
            }
          }}
          placeholder="Chọn tỉnh / thành phố, quận / huyện, phường / xã"
          className={`${inputCls} pr-16`}
        />
        {adminSummary && (
          <button
            type="button"
            aria-label="Xóa địa chỉ hành chính"
            title="Xóa tỉnh / huyện / xã đã điền"
            onMouseDown={(e) => e.preventDefault()}
            onClick={clearAdminAddress}
            className="absolute right-8 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[#6E6E73] hover:bg-[#F5F5F7] hover:text-[#1D1D1F]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          aria-label={pickerOpen ? "Đóng chọn địa chỉ hành chính" : "Mở chọn địa chỉ hành chính"}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => (pickerOpen ? setPickerOpen(false) : openAdminPicker())}
          className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[#6E6E73] hover:bg-[#F5F5F7]"
        >
          <ChevronDown className={`h-4 w-4 transition-transform ${pickerOpen ? "rotate-180" : ""}`} />
        </button>
      </div>
      {pickerOpen && (
        <div className="overflow-hidden rounded-[18px] border border-[#D2D2D7] bg-white shadow-lg">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[#E8E8ED] px-3 py-2.5">
            <span className="text-[13px] font-medium text-[#1D1D1F]">Chọn địa chỉ</span>
            <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-[13px] text-[#1D1D1F]">
              <input type="radio" name={`address-era-${instanceId}`} checked={value.era === "new"} onChange={() => changeEra("new")} className="h-4 w-4 accent-[#0071E3]" />
              Địa chỉ mới
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-[13px] text-[#1D1D1F]">
              <input type="radio" name={`address-era-${instanceId}`} checked={value.era === "old"} onChange={() => changeEra("old")} className="h-4 w-4 accent-[#0071E3]" />
              Địa chỉ cũ
            </label>
            {adminSummary && (
              <button
                type="button"
                onClick={clearAdminAddress}
                className="text-xs font-medium text-[#0071E3]"
              >
                Xóa lựa chọn
              </button>
            )}
          </div>

          <div className={`grid border-b border-[#E8E8ED] ${value.era === "old" ? "grid-cols-3" : "grid-cols-2"}`}>
            {([
              ["province", value.province || "Tỉnh / TP"],
              ...(value.era === "old" ? [["district", value.district || "Quận / Huyện"] as const] : []),
              ["ward", value.ward || "Phường / Xã"],
            ] as const).map(([level, label]) => (
              <button
                key={level}
                type="button"
                disabled={level !== "province" && !value.province}
                onClick={() => { setPickerLevel(level); setPickerQuery(""); }}
                className={`min-w-0 truncate border-b-2 px-2 py-2 text-[13px] disabled:cursor-not-allowed disabled:opacity-40 ${pickerLevel === level ? "border-[#0071E3] font-medium text-[#0071E3]" : "border-transparent text-[#515154]"}`}
                title={label}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative border-b border-[#E8E8ED] p-2">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#86868B]" />
            <input
              type="search"
              value={pickerQuery}
              onChange={(e) => { setPickerQuery(e.target.value); setNote(null); }}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                e.preventDefault();
                e.stopPropagation();
                if (highlightedOption) selectLevelOption(highlightedOption);
              }}
              placeholder="Nhập để tìm kiếm"
              className="h-9 w-full rounded-lg border border-[#D2D2D7] bg-[#F5F5F7] pl-9 pr-3 text-[13px] outline-hidden focus:border-[#0071E3] focus:bg-white"
            />
          </div>

          <div className="max-h-56 overflow-y-auto py-1" role="listbox">
            {filteredLevelOptions.map((option, optionIndex) => {
              const selected = option.name === selectedLevelValue;
              const highlighted = !!highlightedOption && optionIndex === 0;
              return (
                <button
                  key={`${option.code}-${option.name}`}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => selectLevelOption(option)}
                  className={`flex h-10 w-full items-center justify-between gap-2 px-3 text-left text-[13px] hover:bg-[#F5F5F7] ${highlighted ? "bg-[#E8F4FD] font-medium text-[#1D1D1F]" : selected ? "bg-[#F5F5F7] font-medium text-[#1D1D1F]" : "text-[#1D1D1F]"}`}
                >
                  <span className="min-w-0 truncate">{option.name}</span>
                  {selected && <Check className="h-4 w-4 shrink-0 text-[#0071E3]" />}
                </button>
              );
            })}
            {pickerLevel === "ward" && (
              <button
                type="button"
                onClick={() => changeWard(OTHER_VALUE)}
                className="flex h-10 w-full items-center px-3 text-left text-[13px] text-[#0071E3] hover:bg-[#F5F5F7]"
              >
                Tên khác (nhập tay)…
              </button>
            )}
            {filteredLevelOptions.length === 0 && (
              <div className="px-3 py-4 text-center text-xs text-[#86868B]">Không tìm thấy địa danh phù hợp</div>
            )}
          </div>
        </div>
      )}

      {wardOther && (
        <div className="flex gap-1.5">
          <input
            type="text"
            value={value.ward}
            onChange={(e) => set({ ward: e.target.value })}
            placeholder="Nhập tên phường / xã..."
            className={`${inputCls} flex-1`}
          />
          <button
            type="button"
            onClick={() => { setWardOther(false); set({ ward: "" }); }}
            className="h-10 shrink-0 px-2 text-xs font-medium text-[#0071E3]"
          >
            Chọn list
          </button>
        </div>
      )}

      {value.era === "old" && value.province && mappedNewDisplay && !sameName && (
        <div className="truncate text-xs text-[#6E6E73]">{value.province} → {mappedNewDisplay} (mới)</div>
      )}

      {value.era === "old" && value.province && splitTargets && (
        <div className="text-xs text-amber-700">
          Tỉnh Tiền Giang chia thành {splitTargets.join(" và ")} — tỉnh mới xác định theo xã/phường khi đẩy đơn.
        </div>
      )}
      {note && <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-700">{note}</div>}
    </div>
  );
}
