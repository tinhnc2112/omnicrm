// Ban do tinh cu (truoc 07/2025) sang tinh/thanh pho moi (sau sap nhap
// 01/07/2025) theo Nghi quyet 202/2025/QH15 cua Quoc hoi.
//
// Nguon: goi vietnam-provinces 2026.2.3, du lieu cap nhat 2026-02-21,
// so lieu Tong cuc Thong ke (danhmuchanhchinh.nso.gov.vn) — cung goi
// va cung nguon voi file dia gioi cu vietnamAddressData.json (nhanh
// legacy, truoc sap nhap). Da doi chieu voi bo du lieu mo cua Dorabot
// (github.com/Dorabot-io/sap-nhap-2025, phien ban 2026-11-08, chep tu
// cac nghi quyet cua Uy ban Thuong vu Quoc hoi): ca hai nguon deu cho
// 34 tinh/thanh pho va 3.321 phuong/xa/dac khu, khop nhau.
// File du lieu moi: vietnamAddressDataNew.json (34 tinh, 0 huyen — cap
// huyen da bi bai bo — 3.321 phuong/xa/dac khu, cung dinh dang {p, d, w}
// nhu file cu; w tro thang toi ma tinh).
//
// Mot hieu chinh duy nhat so voi nguon GSO: xa ma 6325 o Lang Son duoc
// GSO ghi la "xã Bắc Sơn" (chu thuong) — ca vietnam-provinces lan
// provinces.open-api.vn deu giu nguyen loi nay; ten dung theo Nghi
// quyet 1672/NQ-UBTVQH15 la "Xã Bắc Sơn" nen file moi da viet hoa.
// Quy uoc: map gom MOI tinh cu (62 muc) tru Tinh Tien Giang — tinh
// khong doi ten thi map ve chinh no (vi du "Thanh pho Ha Noi" ->
// "Thanh pho Ha Noi"); tinh bi sap nhap thi map ve ten moi (vi du
// "Tinh Ha Nam" -> "Tinh Ninh Binh"). Tinh Tien Giang la TRUONG HOP
// DAC BIET: bi chia doi — mot phan ve Tinh Dong Thap, mot phan ve Tinh
// Tay Ninh — nen KHONG co trong map nay ma nam trong OLD_PROVINCE_SPLIT
// ben duoi; toNewProvince("Tinh Tien Giang") tra ve null.
//
// Vi du kiem chung (khach gui): "Xom 7, Thon 6, xa Tien Thang, huyen Ly
// Nhan, tinh Ha Nam" — tinh cu "Tinh Ha Nam" -> "Tinh Ninh Binh"; xa cu
// "Xa Tien Thang" (huyen Ly Nhan) sau sap nhap thanh "Xa Nam Ly" thuoc
// Tinh Ninh Binh (gop Xa Tien Thang + Xa Phu Phuc + Xa Hoa Hau, theo
// Nghi quyet 1674/NQ-UBTVQH15, khoan 17; ma xa moi 13627). Ten "Xa Tien
// Thang" khong con ton tai o Ninh Binh moi — chi con mot "Xa Tien Thang"
// khac o Thanh pho Ha Noi (ma 8995).
//
// Luu y: ten trong map viet DAY DU kem loai don vi, khop chinh xac tung
// ky tu voi vietnamAddressData.json (vi du "Tinh Hoa Binh" viet la
// "Tinh Hoà Bình" trong ca hai file). Chi dung ten day du de tra cuu;
// ten viet tat hoac khong dau phai qua buoc chuan hoa cua
// vietnamAddressGazetteer.ts truoc.

// Old province (full name, exactly as in vietnamAddressData.json)
// -> new province/city (full name, as in vietnamAddressDataNew.json).
// 62 entries: 28 renamed by merger + 34 unchanged (self-mapping).
// Tien Giang is deliberately absent here — see OLD_PROVINCE_SPLIT.
export const OLD_TO_NEW_PROVINCE: Record<string, string> = {
  "Thành phố Cần Thơ": "Thành phố Cần Thơ",
  "Thành phố Huế": "Thành phố Huế",
  "Thành phố Hà Nội": "Thành phố Hà Nội",
  "Thành phố Hải Phòng": "Thành phố Hải Phòng",
  "Thành phố Hồ Chí Minh": "Thành phố Hồ Chí Minh",
  "Thành phố Đà Nẵng": "Thành phố Đà Nẵng",
  "Tỉnh An Giang": "Tỉnh An Giang",
  "Tỉnh Bà Rịa - Vũng Tàu": "Thành phố Hồ Chí Minh",
  "Tỉnh Bình Dương": "Thành phố Hồ Chí Minh",
  "Tỉnh Bình Phước": "Tỉnh Đồng Nai",
  "Tỉnh Bình Thuận": "Tỉnh Lâm Đồng",
  "Tỉnh Bình Định": "Tỉnh Gia Lai",
  "Tỉnh Bạc Liêu": "Tỉnh Cà Mau",
  "Tỉnh Bắc Giang": "Tỉnh Bắc Ninh",
  "Tỉnh Bắc Kạn": "Tỉnh Thái Nguyên",
  "Tỉnh Bắc Ninh": "Tỉnh Bắc Ninh",
  "Tỉnh Bến Tre": "Tỉnh Vĩnh Long",
  "Tỉnh Cao Bằng": "Tỉnh Cao Bằng",
  "Tỉnh Cà Mau": "Tỉnh Cà Mau",
  "Tỉnh Gia Lai": "Tỉnh Gia Lai",
  "Tỉnh Hoà Bình": "Tỉnh Phú Thọ",
  "Tỉnh Hà Giang": "Tỉnh Tuyên Quang",
  "Tỉnh Hà Nam": "Tỉnh Ninh Bình",
  "Tỉnh Hà Tĩnh": "Tỉnh Hà Tĩnh",
  "Tỉnh Hưng Yên": "Tỉnh Hưng Yên",
  "Tỉnh Hải Dương": "Thành phố Hải Phòng",
  "Tỉnh Hậu Giang": "Thành phố Cần Thơ",
  "Tỉnh Khánh Hòa": "Tỉnh Khánh Hòa",
  "Tỉnh Kiên Giang": "Tỉnh An Giang",
  "Tỉnh Kon Tum": "Tỉnh Quảng Ngãi",
  "Tỉnh Lai Châu": "Tỉnh Lai Châu",
  "Tỉnh Long An": "Tỉnh Tây Ninh",
  "Tỉnh Lào Cai": "Tỉnh Lào Cai",
  "Tỉnh Lâm Đồng": "Tỉnh Lâm Đồng",
  "Tỉnh Lạng Sơn": "Tỉnh Lạng Sơn",
  "Tỉnh Nam Định": "Tỉnh Ninh Bình",
  "Tỉnh Nghệ An": "Tỉnh Nghệ An",
  "Tỉnh Ninh Bình": "Tỉnh Ninh Bình",
  "Tỉnh Ninh Thuận": "Tỉnh Khánh Hòa",
  "Tỉnh Phú Thọ": "Tỉnh Phú Thọ",
  "Tỉnh Phú Yên": "Tỉnh Đắk Lắk",
  "Tỉnh Quảng Bình": "Tỉnh Quảng Trị",
  "Tỉnh Quảng Nam": "Thành phố Đà Nẵng",
  "Tỉnh Quảng Ngãi": "Tỉnh Quảng Ngãi",
  "Tỉnh Quảng Ninh": "Tỉnh Quảng Ninh",
  "Tỉnh Quảng Trị": "Tỉnh Quảng Trị",
  "Tỉnh Sóc Trăng": "Thành phố Cần Thơ",
  "Tỉnh Sơn La": "Tỉnh Sơn La",
  "Tỉnh Thanh Hóa": "Tỉnh Thanh Hóa",
  "Tỉnh Thái Bình": "Tỉnh Hưng Yên",
  "Tỉnh Thái Nguyên": "Tỉnh Thái Nguyên",
  "Tỉnh Trà Vinh": "Tỉnh Vĩnh Long",
  "Tỉnh Tuyên Quang": "Tỉnh Tuyên Quang",
  "Tỉnh Tây Ninh": "Tỉnh Tây Ninh",
  "Tỉnh Vĩnh Long": "Tỉnh Vĩnh Long",
  "Tỉnh Vĩnh Phúc": "Tỉnh Phú Thọ",
  "Tỉnh Yên Bái": "Tỉnh Lào Cai",
  "Tỉnh Điện Biên": "Tỉnh Điện Biên",
  "Tỉnh Đắk Lắk": "Tỉnh Đắk Lắk",
  "Tỉnh Đắk Nông": "Tỉnh Lâm Đồng",
  "Tỉnh Đồng Nai": "Tỉnh Đồng Nai",
  "Tỉnh Đồng Tháp": "Tỉnh Đồng Tháp",
};

// Old provinces split between two new provinces (Resolution
// 202/2025/QH15). Only one case: Tien Giang — most of it (including
// My Tho) went to Dong Thap; Go Cong area went to Tay Ninh. A ward-
// level lookup is needed to decide which one applies to an address.
export const OLD_PROVINCE_SPLIT: Record<string, string[]> = {
  "Tỉnh Tiền Giang": ["Tỉnh Tây Ninh", "Tỉnh Đồng Tháp"],
};

// Map an old province name to its new province/city name.
// Returns null when the name is unknown OR when the old province was
// split (Tien Giang) — callers must resolve that case by ward.
export function toNewProvince(oldName: string): string | null {
  const key = oldName.trim();
  if (key in OLD_PROVINCE_SPLIT) return null;
  return OLD_TO_NEW_PROVINCE[key] ?? null;
}
