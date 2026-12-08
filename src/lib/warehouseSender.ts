// Nguon su that duy nhat cho dia chi nguoi gui/lay hang: kho xuat hang
// cua don (hoac kho mac dinh cho nhan mau/kiem tra cau hinh).
// Cau hinh SPX chi con giu ten/SDT nguoi gui va nguoi tra cuoc; dia chi
// cu trong ShippingCarrierConfig.settings.sender khong duoc thang kho.

export interface WarehouseAddressSource {
  id?: string | null;
  name?: string | null;
  code?: string | null;
  phone?: string | null;
  province?: string | null;
  district?: string | null;
  ward?: string | null;
  detailAddress?: string | null;
  address?: string | null;
  isDefault?: boolean | null;
}

export interface SenderIdentity {
  name?: string | null;
  phone?: string | null;
}

export interface WarehouseSender {
  name: string;
  phone: string;
  state: string; // tinh/thanh pho
  city: string; // quan/huyen
  district: string; // phuong/xa
  detailAddress: string;
  addressText: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  source: "warehouse";
}

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

function normalized(value: string): string {
  return value
    .toLocaleLowerCase("vi-VN")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Ghep dia chi kho de in nhan. Neu o chi tiet da chua san phan hanh
 * chinh (vd "Duc Minh, Tp Hai Duong") thi giu nguyen, khong lap lai
 * va tuyet doi khong bo sung dia chi tu cau hinh cu.
 */
export function composeWarehouseAddress(
  warehouse: WarehouseAddressSource | null | undefined
): string {
  if (!warehouse) return "";
  const parts = [
    clean(warehouse.detailAddress || warehouse.address),
    clean(warehouse.ward),
    clean(warehouse.district),
    clean(warehouse.province),
  ].filter(Boolean);
  const out: string[] = [];
  for (const part of parts) {
    const key = normalized(part);
    if (!key) continue;
    if (out.some((existing) => normalized(existing).includes(key))) continue;
    out.push(part);
  }
  return out.join(", ");
}

export function senderFromWarehouse(
  warehouse: WarehouseAddressSource | null | undefined,
  identity?: SenderIdentity | null
): WarehouseSender {
  const detailAddress = clean(warehouse?.detailAddress || warehouse?.address);
  return {
    name: clean(identity?.name) || clean(warehouse?.name),
    phone: clean(warehouse?.phone) || clean(identity?.phone),
    state: clean(warehouse?.province),
    city: clean(warehouse?.district),
    district: clean(warehouse?.ward),
    detailAddress,
    addressText: composeWarehouseAddress(warehouse),
    warehouseId: clean(warehouse?.id),
    warehouseCode: clean(warehouse?.code),
    warehouseName: clean(warehouse?.name),
    source: "warehouse",
  };
}

export function missingWarehouseSenderFields(sender: WarehouseSender): string[] {
  const missing: string[] = [];
  if (!sender.warehouseId) missing.push("kho xuất hàng");
  if (!sender.name) missing.push("tên người gửi");
  if (!sender.phone) missing.push("SĐT người gửi/kho");
  if (!sender.detailAddress) missing.push("địa chỉ chi tiết của kho");
  if (!sender.district) missing.push("phường/xã của kho");
  if (!sender.city) missing.push("quận/huyện của kho");
  if (!sender.state) missing.push("tỉnh/thành phố của kho");
  return missing;
}

export function warehouseSenderError(sender: WarehouseSender): string | null {
  const missing = missingWarehouseSenderFields(sender);
  if (missing.length === 0) return null;
  const warehouseLabel = sender.warehouseCode
    ? `kho ${sender.warehouseCode}`
    : "kho xuất hàng";
  return `Chưa đủ địa chỉ lấy hàng từ ${warehouseLabel}: thiếu ${missing.join(", ")}. Hãy bổ sung trong tab Kho hàng; app không dùng địa chỉ người gửi cũ trong cấu hình SPX.`;
}
