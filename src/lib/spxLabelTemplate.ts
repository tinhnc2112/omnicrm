// Mau in van don (nhan giao hang) SPX — ban goc lay tu Pancake, anh gui
// 03/12/2026 (file ~/workspace/fbcrm_probe/spx_label_template_pancake.html).
// BAN V2 (03/12/2026, sua theo anh in that bang may nhiet + anh chup):
// - Bo logo SPX; ma QR doi len tren trai (cho logo cu); dong "Lan thu"
//   (so lan in + ngay gio) chuyen XUONG NGAY DUOI ma QR.
// - Ma van don in font TO (22px, gan bang chieu rong ma vach).
// - SORT_CODE dat NGAY DUOI ma van don.
// - Bo dong "Tien thu ho (COD)".
// - Them le 4mm hai ben + 1mm tren de may in nhiet khong cat mat chu;
//   noi dung bat dau sat mep tren; toan bo vua gon trong 1 tem 100mm
//   (bo cot trong thua, giam padding, bang noi dung hang full width).
// BAN V3 (03/12/2026, giay that cua anh la 75mm ngang x 80mm doc, KHONG
// phai 100mm): doi kho nhan sang 75mm rong x 80mm cao (portrait, khong
// xoay) — ban V2 rong 100mm nen may in xoay 90 do de nhet vua giay 75mm,
// lam nhan in doc va tran sang 2 tem. Layout giu nguyen nhu V2 (QR tren
// trai + ma vach ben phai, SORT_CODE ngay duoi ma van don, khong logo SPX,
// khong dong COD, "Lan thu" ngay duoi QR), chi thu hep: le 2mm hai ben,
// ma van don 18px (de vua cot ma vach 54mm), @page co dinh 75mm 80mm.
// Khi can sua, sua trong phan Cai dat (luu de len
// data/spx_label_template.json); ban nay la ban mac dinh de
// "Khoi phuc mau mac dinh".
// BAN V4 (03/12/2026, nhan V3 van in ra 2 tem): nguyen nhan goc KHONG phai
// mau — driver may in HPRT N51 tren may anh de kho giay mac dinh
// 76x127mm (khong co 75x80 trong danh sach), nen moi trang in dai 127mm;
// giay that chi 80mm/tem nen moi trang lech 47mm so voi ranh tem -> nhan
// tach lam 2 tem (tem 1 trong 60% o dau). Da sua driver ve 75x80mm
// (them form "75x80" + SetPrinter DEVMODE) — xem script
// ~/workspace/fbcrm_probe/label75_fix/set_paper_75x80.ps1 (+.d.ps1).
// Them break-inside:avoid cho khung nhan de phong nhan bi cat doi trang.

import { sanitizeLabelHtml } from "./labelSanitize";

export const SPX_LABEL_TEMPLATE_DEFAULT = `<style>
  .barcode-box img,
  .barcode-box svg,
  .barcode-box canvas {
    max-width: 100% !important;
    width: auto !important;
    height: auto !important;
    object-fit: contain;
    display: block;
  }
</style>
<div style="font-family: verdana,arial,sans-serif; font-size: 9px; box-sizing: border-box; width: 75mm; padding: 1mm 2mm 2mm; overflow: hidden; break-inside: avoid; page-break-inside: avoid;">
<div style="display: flex; box-sizing: border-box; width: 100%;">
<div style="box-sizing: border-box; width: 24%; padding-right: 2px; text-align: center;">
<div style="display: flex; justify-content: center;">{TRACKING_QR}</div>
<div style="font-size: 7px; line-height: 1.3; margin-top: 2px;">Lần thứ: {PRINTING_COUNT}</div>
<div style="font-size: 7px; line-height: 1.3;">{PRINTING_TIME}</div>
</div>
<div style="box-sizing: border-box; width: 76%; padding-left: 3px; overflow: hidden;">
<div class="barcode-box" style="font-family: Arial,Helvetica,sans-serif; text-align: left; max-width: 100%; overflow: hidden;">{TRACKING_BARCODE}</div>
<div style="font-size: 11px; font-weight: 700; font-family: Arial,Helvetica,sans-serif; margin-top: 1px;">{SORT_CODE}</div>
</div>
</div>
<div style="display: flex; margin-top: 2px;">
<div style="flex: 1; padding-right: 4px;"><span style="font-size: 9px;"><strong style="line-height: 1.25;">Từ: </strong></span>
<div><span style="font-size: 9px; line-height: 1.25;">{LABEL_SENDER_ADDRESS}</span></div>
<div><span style="font-size: 9px; line-height: 1.25;">SĐT: {WAREHOUSE_PHONE_NUMBER_HIDE}</span></div>
</div>
<div style="flex: 1; padding-left: 4px;"><span style="font-size: 9px;"><strong style="line-height: 1.25;">Đến: </strong></span>
<div><span style="font-size: 9px; line-height: 1.25;">{SHIPPING_ADDRESS_HIDE}</span></div>
<div><span style="font-size: 9px; line-height: 1.25;">SĐT: {BUYER_PHONE_NUMBER_HIDDEN}</span></div>
</div>
</div>
<div style="margin-top: 3px;">
<div style="font-size: 11px;"><strong>Nội dung hàng (Tổng SL sản phẩm: {TOTAL_PRODUCT_QUANTITY})</strong></div>
<div>{PRODUCT_CUSTOM}</div>
</div>
</div>`;

export interface SpxLabelData {
  printingCount: number;
  printingTime: string; // da dinh dang, vd "13:34 03/12/2026" (khong khoang trang dau)
  trackingBarcodeHtml: string;
  labelSenderAddress: string;
  /** @deprecated Alias cũ; luôn map sang địa chỉ in trên nhãn. */
  warehouseAddress?: string;
  warehousePhoneHidden: string;
  shippingAddressHidden: string;
  buyerPhoneHidden: string;
  trackingQrHtml: string;
  sortCode: string;
  totalProductQuantity: number;
  productCustom: string;
}

export const SPX_LABEL_PLACEHOLDERS: { key: string; desc: string }[] = [
  { key: "{PRINTING_COUNT}", desc: "Số lần in (tự tăng mỗi lần in)" },
  { key: "{PRINTING_TIME}", desc: "Giờ in" },
  { key: "{TRACKING_BARCODE}", desc: "Mã vạch của mã vận đơn" },
  { key: "{LABEL_SENDER_ADDRESS}", desc: "Địa chỉ in trên nhãn (cấu hình riêng, không phải địa chỉ kho/lấy hàng SPX)" },
  { key: "{WAREHOUSE_ADDRESS}", desc: "Tên cũ của {LABEL_SENDER_ADDRESS}; vẫn in địa chỉ trên nhãn" },
  { key: "{WAREHOUSE_PHONE_NUMBER_HIDE}", desc: "SĐT người gửi (che giữa)" },
  { key: "{SHIPPING_ADDRESS_HIDE}", desc: "Địa chỉ người nhận" },
  { key: "{BUYER_PHONE_NUMBER_HIDDEN}", desc: "SĐT người nhận (che giữa)" },
  { key: "{TRACKING_QR}", desc: "Mã QR của mã vận đơn" },
  { key: "{SORT_CODE}", desc: "Mã phân loại SPX (vd HN-20-10-TX05-N)" },
  { key: "{TOTAL_PRODUCT_QUANTITY}", desc: "Tổng số lượng sản phẩm" },
  { key: "{PRODUCT_CUSTOM}", desc: "Bảng nội dung hàng (Sản phẩm | KL | SL)" },
];

/** Dien du lieu that vao mau nhan. Placeholder nao khong co du lieu thi de trong.
 * Rieng {PRODUCT_CUSTOM} la HTML bang do code tu dung (ten mon + KL + SL) nen
 * KHONG escape — ten mon trong tung o da duoc escape khi dung bang. */
export function fillSpxLabelTemplate(template: string, d: SpxLabelData): string {
  const map: Record<string, string> = {
    "{PRINTING_COUNT}": String(d.printingCount),
    "{PRINTING_TIME}": d.printingTime,
    "{TRACKING_BARCODE}": d.trackingBarcodeHtml,
    "{LABEL_SENDER_ADDRESS}": escapeHtml(d.labelSenderAddress || d.warehouseAddress || ""),
    "{WAREHOUSE_ADDRESS}": escapeHtml(d.labelSenderAddress || d.warehouseAddress || ""),
    "{WAREHOUSE_PHONE_NUMBER_HIDE}": escapeHtml(d.warehousePhoneHidden),
    "{SHIPPING_ADDRESS_HIDE}": escapeHtml(d.shippingAddressHidden),
    "{BUYER_PHONE_NUMBER_HIDDEN}": escapeHtml(d.buyerPhoneHidden),
    "{TRACKING_QR}": d.trackingQrHtml,
    "{SORT_CODE}": escapeHtml(d.sortCode),
    "{TOTAL_PRODUCT_QUANTITY}": String(d.totalProductQuantity),
  };
  // Sanitize the (user-editable) template before filling; generated
  // barcode/QR/product HTML is inserted afterwards and stays intact.
  let out = sanitizeLabelHtml(template);
  for (const [k, v] of Object.entries(map)) {
    out = out.split(k).join(v);
  }
  // {PRODUCT_CUSTOM} la HTML bang (khong escape); thay sau cung.
  out = out.split("{PRODUCT_CUSTOM}").join(d.productCustom || "");
  // Placeholder nao con sot (mau cu con {LOGO_SHOPEE}/{TOTAL_COD} hoac mau
  // sua tay them cho khac) thi xoa sach.
  return out.replace(/\{[A-Z_]+\}/g, "");
}

/**
 * Ten san pham CHI de in tren tem. Anh chot 11/12/2026: HANH in tren
 * tem la "HA"; ten/SKU trong DB va ten mon gui SPX (HANH 100g/200g)
 * giu nguyen day du. San pham khac giu nguyen ten.
 */
export function labelProductDisplayName(name: string, sku?: string): string {
  const base = (name || "").replace(/\s*\([^()]*\)\s*$/, "").trim();
  const skuBase = (sku || "").trim().toUpperCase().replace(/[-_ ]?(100|200)G?$/, "");
  if (base.toUpperCase() === "HANH" || skuBase === "HANH") return "HA";
  return base;
}

export function escapeHtml(s: string): string {
  return (s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // Bao mat (audit 03/12, L1): them dau nhay don cho du bo escape.
    .replace(/'/g, "&#39;");
}

/** Che giua so dien thoai VN: 0867000224 -> 08******24. */
export function maskVnPhone(phone: string): string {
  let p = (phone || "").replace(/[\s.]/g, "");
  if (/^84\d{9}$/.test(p)) p = "0" + p.slice(2);
  if (!/^\d{10}$/.test(p)) return phone || "";
  return p.slice(0, 2) + "******" + p.slice(-2);
}
