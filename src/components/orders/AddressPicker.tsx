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

import React, { useMemo, useState } from "react";
import { parseVietnameseAddress } from "@/lib/vietnameseAddressParser";
import {
  listProvinces,
  listDistrictsByProvince,
  listWardsByDistrict,
  provinceCodeFromDisplay,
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
import {
  formatAddressCandidateTime,
  type AddressCandidate,
} from "@/lib/addressCandidates";

export type AddressEra = "old" | "new";

export interface AddressPickerValue {
  era: AddressEra;
  province: string; // ten hien thi kieu bo tach, vd "Ha Nam", "TP. Ha Noi"
  district: string; // chi che do cu, che do moi de ""
  ward: string; // ten day du kem loai don vi, vd "Xa Tien Thang"
  detail: string; // so nha, duong, thon/xom (gom ca hamlet neu co)
}

export const EMPTY_ADDRESS: AddressPickerValue = {
  era: "old",
  province: "",
  district: "",
  ward: "",
  detail: "",
};

// Ghep 4 phan thanh chuoi dia chi day du (kieu cu: detail, ward,
// district, province) — dung lam fullAddress / customerAddress.
export function buildFullAddress(v: AddressPickerValue): string {
  return [v.detail, v.ward, v.district, v.province].filter(Boolean).join(", ");
}

export function hasAddressPickerValue(v?: Partial<AddressPickerValue> | null): boolean {
  return !!(v?.province || v?.district || v?.ward || v?.detail);
}

export function sameAddressPickerValue(
  a?: Partial<AddressPickerValue> | null,
  b?: Partial<AddressPickerValue> | null
): boolean {
  const norm = (x?: string) => (x || "").trim().toLowerCase();
  return (
    norm(a?.province) === norm(b?.province) &&
    norm(a?.district) === norm(b?.district) &&
    norm(a?.ward) === norm(b?.ward) &&
    norm(a?.detail) === norm(b?.detail)
  );
}

export function addressPickerValueFromParts(parts?: {
  province?: string;
  district?: string;
  ward?: string;
  detail?: string;
  detailAddress?: string;
  era?: AddressEra;
} | null): AddressPickerValue {
  return {
    era: parts?.era || "old",
    province: parts?.province || "",
    district: parts?.district || "",
    ward: parts?.ward || "",
    detail: parts?.detail || parts?.detailAddress || "",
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


function fillOldAddressValue(
  parsed: { province: string; district: string; ward: string },
  detail: string
): { next: AddressPickerValue; note: string | null; wardOther: boolean } {
  const provCode = parsed.province ? provinceCodeFromDisplay(parsed.province) : null;
  if (parsed.province && !provCode) {
    return {
      next: { era: "old", province: "", district: "", ward: "", detail },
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
    for (const d of dists) {
      const hit = matchOption(listWardsByDistrict(d.code), parsed.ward);
      if (hit) {
        district = d.name;
        ward = hit.name;
        break;
      }
    }
  }
  if (parsed.ward && !ward) {
    ward = parsed.ward;
    wardFreeText = true;
    noteText = `Không tìm thấy “${parsed.ward}” trong tỉnh ${province} (địa giới cũ) — đã giữ nguyên tên, kiểm tra lại trước khi lưu.`;
  }
  return {
    next: { era: "old", province, district, ward, detail },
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
      };
    }
  }
  return fillOldAddressValue({ province, district, ward }, detail).next;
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
  // Ban gon cho Chi tiet don hang: o dan 1 dong, cac cap dia gioi nam
  // tren cung mot hang de khong lap/chiem chieu cao nhu form tao don.
  compact?: boolean;
}

export function AddressPicker({ value, onChange, onPasteFocus, onAddressFocus, compact = false }: AddressPickerProps) {
  const [pasteText, setPasteText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [wardOther, setWardOther] = useState(false);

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

  const set = (patch: Partial<AddressPickerValue>) => onChange({ ...value, ...patch });

  function fillOld(
    parsed: { province: string; district: string; ward: string },
    detail: string
  ): { next: AddressPickerValue; note: string | null } {
    const filled = fillOldAddressValue(parsed, detail);
    setWardOther(filled.wardOther);
    return { next: filled.next, note: filled.note };
  }

  function applyPaste() {
    const text = pasteText.trim();
    if (!text) return;
    const parsed = parseVietnameseAddress(text);
    if (!parsed) {
      setNote("Không tách được địa chỉ từ đoạn vừa dán — kiểm tra lại hoặc chọn tay từng mục.");
      return;
    }
    const detail = [parsed.hamlet, parsed.detail].filter(Boolean).join(", ");
    // Che do Moi: thu anh xa tinh cu sang tinh moi + tim xa trong tinh
    // moi. Chi giu che do Moi khi ca tinh moi lan xa deu khop; neu khong
    // thi tu chuyen ve che do Cu (xa cu khong con trong bo moi).
    if (value.era === "new" && parsed.province) {
      const fullOld = displayToFullProvince(parsed.province);
      const newName = toNewProvince(fullOld);
      if (!newName) {
        // Tien Giang bi chia doi (khong co ten moi duy nhat) hoac tinh
        // la — ve che do Cu de giu dung ten khach ghi.
        const filled = fillOld(parsed, detail);
        onChange(filled.next);
        setNote(
          filled.note ||
            (fullOld in OLD_PROVINCE_SPLIT
              ? `Tỉnh Tiền Giang chia thành ${OLD_PROVINCE_SPLIT[fullOld].join(" và ")} — đã chuyển về địa giới cũ, tỉnh mới xác định theo xã/phường khi đẩy đơn.`
              : `Không xác định được tỉnh mới cho “${parsed.province}” — đã chuyển về địa giới cũ.`)
        );
        return;
      }
      const newDisplay = fullToDisplayProvince(newName);
      const newCode = newProvinceCodeFromDisplay(newDisplay);
      const wardHit = newCode && parsed.ward ? findNewWard(newCode, parsed.ward) : null;
      if (wardHit) {
        setWardOther(false);
        onChange({ era: "new", province: newDisplay, district: "", ward: wardHit.name, detail });
        setNote(
          parsed.province !== newDisplay
            ? `Đã đổi “${parsed.province}” thành “${newDisplay}” (địa giới mới).`
            : null
        );
        return;
      }
      // Xa khong con trong tinh moi: ve che do Cu + goi y ten moi neu biet.
      const filled = fillOld(parsed, detail);
      onChange(filled.next);
      const successor = KNOWN_WARD_SUCCESSORS[`${bareOf(parsed.province)}|${bareOf(parsed.ward)}`];
      setNote(
        successor
          ? `“${parsed.ward}” đã hợp nhất thành “${successor}” (${newDisplay} mới) — đã chuyển về địa giới cũ để giữ đúng tên xã.`
          : `“${parsed.ward}” không còn trong tỉnh ${newDisplay} (mới) — đã chuyển về địa giới cũ; chọn xã mới trong danh sách tỉnh ${newDisplay} nếu cần.`
      );
      return;
    }
    // Che do Cu (mac dinh): dien truc tiep tu bo tach.
    const filled = fillOld(parsed, detail);
    onChange(filled.next);
    setNote(filled.note);
  }

  function changeEra(era: AddressEra) {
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
        // Tim xa trong toan tinh cu de biet huyen chua no.
        let found = false;
        for (const d of listDistrictsByProvince(provCode)) {
          if (matchOption(listWardsByDistrict(d.code), ward)) {
            district = d.name;
            found = true;
            break;
          }
        }
        if (!found) {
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
  }

  function changeDistrict(name: string) {
    set({ district: name, ward: "" });
    setWardOther(false);
  }

  function changeWard(name: string) {
    if (name === OTHER_VALUE) {
      setWardOther(true);
      set({ ward: "" });
      return;
    }
    setWardOther(false);
    set({ ward: name });
  }

  const selectCls = compact
    ? "w-full min-w-0 h-9 px-2 bg-white border border-[#D2D2D7] rounded-lg text-xs text-[#1D1D1F] outline-hidden"
    : "w-full h-10 px-3 bg-white border border-[#D2D2D7] rounded-lg text-[13px] text-[#1D1D1F] outline-hidden";
  const inputCls = compact
    ? "w-full min-w-0 h-9 px-2.5 bg-white border border-[#D2D2D7] rounded-lg text-[13px] text-[#1D1D1F] outline-hidden"
    : "w-full h-10 px-3 bg-white border border-[#D2D2D7] rounded-lg text-[13px] text-[#1D1D1F] outline-hidden";
  const labelCls = compact
    ? "text-[11px] font-medium text-[#6E6E73] block mb-0.5 truncate"
    : "text-xs font-medium text-[#6E6E73] block mb-0.5";

  const provinceOptions = withCurrent(
    value.era === "old" ? oldProvinces : newProvinces,
    value.province
  );
  const wardOptions = withCurrent(value.era === "old" ? oldWards : newWards, value.ward);

  return (
    <div className="space-y-2" onFocusCapture={onAddressFocus}>
      {/* Dan dia chi day du de tu dien */}
      <div>
        {!compact && <label className={labelCls}>Dán địa chỉ đầy đủ để tự điền</label>}
        <textarea
          rows={compact ? 1 : 2}
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          onBlur={applyPaste}
          onFocus={onPasteFocus}
          placeholder="Vd: Xóm 7, Thôn 6, xã Tiến Thắng, huyện Lý Nhân, tỉnh Hà Nam"
          className={`w-full px-3 bg-white border border-[#D2D2D7] rounded-lg text-[13px] text-[#1D1D1F] outline-hidden resize-none ${compact ? "h-9 py-2" : "py-2"}`}
        />
        <div className="mt-1 flex items-start justify-between gap-2">
          {!compact && (
            <span className="text-xs text-[#6E6E73]">
              Dán xong bấm ra ngoài hoặc bấm “Tự điền” — địa chỉ sẽ tự tách vào các mục bên dưới.
            </span>
          )}
          <button
            type="button"
            onClick={applyPaste}
            className={`shrink-0 h-8 px-3 bg-[#0071E3] text-white rounded-lg text-xs font-medium ${compact ? "ml-auto" : ""}`}
          >
            Tự điền
          </button>
        </div>
      </div>

      {/* Chon che do dia gioi */}
      <div className="flex bg-[#F5F5F7] rounded-lg p-0.5 border border-[#D2D2D7]">
        <button
          type="button"
          onClick={() => changeEra("old")}
          className={`flex-1 h-8 rounded-md text-[13px] ${
            value.era === "old"
              ? "bg-white shadow-sm font-medium text-[#1D1D1F]"
              : "text-[#6E6E73]"
          }`}
        >
          {compact ? "Địa giới cũ" : "Cũ (trước 07/2025)"}
        </button>
        <button
          type="button"
          onClick={() => changeEra("new")}
          className={`flex-1 h-8 rounded-md text-[13px] ${
            value.era === "new"
              ? "bg-white shadow-sm font-medium text-[#1D1D1F]"
              : "text-[#6E6E73]"
          }`}
        >
          {compact ? "Địa giới mới" : "Mới (từ 07/2025)"}
        </button>
      </div>

      {/* Ten moi da anh xa / truong hop chia doi */}
      {value.era === "old" && value.province && mappedNewDisplay && !sameName && (
        <div className="text-xs text-[#0071E3]">
          {value.province} → {mappedNewDisplay} (mới)
        </div>
      )}
      {value.era === "old" && value.province && splitTargets && (
        <div className="text-xs text-amber-700">
          Tỉnh Tiền Giang chia thành {splitTargets.join(" và ")} — tỉnh mới xác định theo
          xã/phường khi đẩy đơn, không đoán trước.
        </div>
      )}
      {value.era === "new" && value.province && (
        <div className="text-xs text-[#6E6E73]">
          Địa giới mới (từ 07/2025): {value.province} — không còn cấp quận/huyện.
        </div>
      )}

      <div className={compact ? `grid gap-2 ${value.era === "old" ? "grid-cols-3" : "grid-cols-2"}` : "space-y-2"}>
      {/* Tinh / TP */}
      <div className="min-w-0">
        <label className={labelCls}>Tỉnh / Thành phố</label>
        <select
          value={value.province}
          onChange={(e) => changeProvince(e.target.value)}
          className={selectCls}
        >
          <option value="">— Chọn tỉnh / thành phố —</option>
          {provinceOptions.map((p) => (
            <option key={`${p.code}-${p.name}`} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {/* Quan / Huyen — chi che do cu */}
      {value.era === "old" && (
        <div className="min-w-0">
          <label className={labelCls}>Quận / Huyện</label>
          <select
            value={value.district}
            onChange={(e) => changeDistrict(e.target.value)}
            disabled={!value.province}
            className={selectCls}
          >
            <option value="">— Chọn quận / huyện —</option>
            {withCurrent(districts, value.district).map((d) => (
              <option key={`${d.code}-${d.name}`} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Phuong / Xa */}
      <div className="min-w-0">
        <label className={labelCls}>Phường / Xã</label>
        {wardOther ? (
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
              onClick={() => {
                setWardOther(false);
                set({ ward: "" });
              }}
              className="shrink-0 h-10 px-2 text-xs text-[#0071E3] font-medium"
            >
              Chọn list
            </button>
          </div>
        ) : (
          <select
            value={value.ward}
            onChange={(e) => changeWard(e.target.value)}
            disabled={!value.province || (value.era === "old" && !value.district && oldWards.length === 0)}
            className={selectCls}
          >
            <option value="">— Chọn phường / xã —</option>
            {wardOptions.map((w) => (
              <option key={`${w.code}-${w.name}`} value={w.name}>
                {w.name}
              </option>
            ))}
            <option value={OTHER_VALUE}>Tên khác (nhập tay)…</option>
          </select>
        )}
      </div>
      </div>

      {/* So nha / duong / thon xom */}
      <div>
        <label className={labelCls}>Số nhà, đường, thôn / xóm</label>
        <input
          type="text"
          value={value.detail}
          onChange={(e) => set({ detail: e.target.value })}
          placeholder="Vd: Số 12 đường Nguyễn Trãi, Xóm 7"
          className={inputCls}
        />
      </div>

      {note && <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">{note}</div>}
    </div>
  );
}
