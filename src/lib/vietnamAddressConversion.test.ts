import { describe, expect, it } from "vitest";
import {
  AmbiguousLegacyAddressError,
  assertSpxResolvedAddressMatches,
  convertLegacyAddress,
} from "./vietnamAddressConversion";

describe("convertLegacyAddress", () => {
  it("Long Thanh / Phung Hiep / Hau Giang -> Thanh Hoa / Can Tho", () => {
    expect(
      convertLegacyAddress({
        province: "Hậu Giang",
        district: "Huyện Phụng Hiệp",
        ward: "Xã Long Thạnh",
      })
    ).toEqual({
      province: "Thành phố Cần Thơ",
      ward: "Xã Thạnh Hòa",
      converted: true,
    });
  });

  it("xa Long Thanh trung ten o tinh khac giu dung ngu canh huyen/tinh", () => {
    expect(
      convertLegacyAddress({
        province: "Long An",
        district: "Huyện Thủ Thừa",
        ward: "Xã Long Thạnh",
      })
    ).toMatchObject({ province: "Tỉnh Tây Ninh", ward: "Xã Tân Long" });
    expect(
      convertLegacyAddress({
        province: "Kiên Giang",
        district: "Huyện Giồng Riềng",
        ward: "Xã Long Thạnh",
      })
    ).toMatchObject({ province: "Tỉnh An Giang", ward: "Xã Long Thạnh" });
    expect(
      convertLegacyAddress({
        province: "Bạc Liêu",
        district: "Huyện Vĩnh Lợi",
        ward: "Xã Long Thạnh",
      })
    ).toMatchObject({ province: "Tỉnh Cà Mau", ward: "Xã Hòa Bình" });
  });

  it("chi co xa + tinh cu van chuyen khi duy nhat", () => {
    expect(
      convertLegacyAddress({ province: "Hậu Giang", ward: "Xã Long Thạnh" })
    ).toMatchObject({ province: "Thành phố Cần Thơ", ward: "Xã Thạnh Hòa" });
  });

  it("tinh da ghi ten moi nhung xa van ten cu", () => {
    expect(
      convertLegacyAddress({ province: "Cần Thơ", ward: "Xã Long Thạnh" })
    ).toMatchObject({ province: "Thành phố Cần Thơ", ward: "Xã Thạnh Hòa" });
  });

  it("dia chi moi dung thi giu nguyen", () => {
    expect(
      convertLegacyAddress({
        province: "Thành phố Cần Thơ",
        ward: "Xã Thạnh Hòa",
      })
    ).toEqual({
      province: "Thành phố Cần Thơ",
      ward: "Xã Thạnh Hòa",
      converted: false,
    });
  });

  it("tinh cu sap nhap Hai Duong -> Hai Phong", () => {
    expect(
      convertLegacyAddress({
        province: "Hải Dương",
        district: "Huyện Nam Sách",
        ward: "Thị trấn Nam Sách",
      })
    ).toMatchObject({ province: "Thành phố Hải Phòng" });
  });

  it("xa cu bi chia cho nhieu xa moi thi chan, khong doan", () => {
    expect(() =>
      convertLegacyAddress({
        province: "An Giang",
        district: "Huyện An Phú",
        ward: "Xã Phú Hội",
      })
    ).toThrow(AmbiguousLegacyAddressError);
  });
});

describe("assertSpxResolvedAddressMatches", () => {
  it("chan SPX tra xa trung ten o tinh khac", () => {
    expect(() =>
      assertSpxResolvedAddressMatches(
        { province: "Thành phố Cần Thơ", ward: "Xã Thạnh Hòa" },
        { state: "Tỉnh An Giang", city: "Xã Long Thạnh" }
      )
    ).toThrow(/lệch tuyến/);
    expect(() =>
      assertSpxResolvedAddressMatches(
        { province: "Thành phố Cần Thơ", ward: "Xã Thạnh Hòa" },
        { state: "Tỉnh Long An", city: "Xã Long Thạnh" }
      )
    ).toThrow(/lệch tuyến/);
  });

  it("cho qua khi tinh/xa khop", () => {
    expect(() =>
      assertSpxResolvedAddressMatches(
        { province: "Thành phố Cần Thơ", ward: "Xã Thạnh Hòa" },
        { state: "Thành phố Cần Thơ", city: "Xã Thạnh Hòa" }
      )
    ).not.toThrow();
  });
});
