// Kieu + helper nhe cua AddressPicker, tach khoi component de trang nao
// chi can gia tri dia chi (state form) khong keo theo bang dia gioi JSON
// (~425KB) trong AddressPicker. Component that tai lazy qua
// LazyAddressPicker.
export type AddressEra = "old" | "new";

export interface AddressPickerValue {
  era: AddressEra;
  province: string;
  district: string;
  ward: string;
  detail: string;
  // Complete entered address exactly as typed/pasted. Split fields are
  // routing hints; buildFullAddress must not reconstruct/lose landmarks
  // or order while the split fields have not been manually edited.
  originalAddress?: string;
}

export const EMPTY_ADDRESS: AddressPickerValue = {
  era: "old",
  province: "",
  district: "",
  ward: "",
  detail: "",
};

export function buildFullAddress(v: AddressPickerValue): string {
  if ((v.originalAddress || "").trim()) return (v.originalAddress || "").trim();
  return [v.detail, v.ward, v.district, v.province].filter(Boolean).join(", ");
}

export function hasAddressPickerValue(
  v?: Partial<AddressPickerValue> | null
): boolean {
  return !!(v?.province || v?.district || v?.ward || v?.detail || v?.originalAddress);
}

export function sameAddressPickerValue(
  a?: Partial<AddressPickerValue> | null,
  b?: Partial<AddressPickerValue> | null
): boolean {
  const norm = (x?: string) => (x || "").trim().toLowerCase();
  return (
    (a?.era || "old") === (b?.era || "old") &&
    norm(a?.province) === norm(b?.province) &&
    norm(a?.district) === norm(b?.district) &&
    norm(a?.ward) === norm(b?.ward) &&
    norm(a?.detail) === norm(b?.detail) &&
    norm(a?.originalAddress) === norm(b?.originalAddress)
  );
}
