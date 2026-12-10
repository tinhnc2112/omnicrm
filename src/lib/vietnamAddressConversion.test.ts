import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AmbiguousLegacyAddressError,
  assertSpxResolvedAddressMatches,
  convertLegacyAddress,
} from "./vietnamAddressConversion";

describe("convertLegacyAddress", () => {
  it("Long Thanh / Phung Hiep / Hau Giang -> Thanh Hoa / Can Tho", () => {
    assert.deepEqual(
      convertLegacyAddress({
        province: "Hậu Giang",
        district: "Huyện Phụng Hiệp",
        ward: "Xã Long Thạnh",
      }),
      { province: "Thành phố Cần Thơ", ward: "Xã Thạnh Hòa", converted: true }
    );
  });

  it("Trung Hung / Yen My / Hung Yen khong nham Trung Hung / Co Do / Can Tho", () => {
    assert.deepEqual(
      convertLegacyAddress({
        province: "Hưng Yên",
        district: "Huyện Yên Mỹ",
        ward: "Xã Trung Hưng",
      }),
      { province: "Tỉnh Hưng Yên", ward: "Xã Yên Mỹ", converted: true }
    );
    assert.deepEqual(
      convertLegacyAddress({
        province: "Cần Thơ",
        district: "Huyện Cờ Đỏ",
        ward: "Xã Trung Hưng",
      }),
      { province: "Thành phố Cần Thơ", ward: "Xã Trung Hưng", converted: true }
    );
  });

  it("xa Long Thanh trung ten o tinh khac giu dung ngu canh huyen/tinh", () => {
    assert.deepEqual(
      convertLegacyAddress({
        province: "Long An",
        district: "Huyện Thủ Thừa",
        ward: "Xã Long Thạnh",
      }),
      { province: "Tỉnh Tây Ninh", ward: "Xã Tân Long", converted: true }
    );
    assert.deepEqual(
      convertLegacyAddress({
        province: "Kiên Giang",
        district: "Huyện Giồng Riềng",
        ward: "Xã Long Thạnh",
      }),
      { province: "Tỉnh An Giang", ward: "Xã Long Thạnh", converted: true }
    );
    assert.deepEqual(
      convertLegacyAddress({
        province: "Bạc Liêu",
        district: "Huyện Vĩnh Lợi",
        ward: "Xã Long Thạnh",
      }),
      { province: "Tỉnh Cà Mau", ward: "Xã Hòa Bình", converted: true }
    );
  });

  it("chi co xa + tinh cu van chuyen khi duy nhat", () => {
    assert.deepEqual(
      convertLegacyAddress({ province: "Hậu Giang", ward: "Xã Long Thạnh" }),
      { province: "Thành phố Cần Thơ", ward: "Xã Thạnh Hòa", converted: true }
    );
  });

  it("tinh da ghi ten moi nhung xa van ten cu", () => {
    assert.deepEqual(
      convertLegacyAddress({ province: "Cần Thơ", ward: "Xã Long Thạnh" }),
      { province: "Thành phố Cần Thơ", ward: "Xã Thạnh Hòa", converted: true }
    );
  });

  it("Hoi Nghia / Tan Uyen / Binh Duong -> Binh Co / Ho Chi Minh", () => {
    assert.deepEqual(
      convertLegacyAddress({
        province: "Bình Dương",
        district: "Thành phố Tân Uyên",
        ward: "Phường Hội Nghĩa",
      }),
      {
        province: "Thành phố Hồ Chí Minh",
        ward: "Phường Bình Cơ",
        converted: true,
      }
    );
    assert.deepEqual(
      convertLegacyAddress({
        province: "Thành phố Hồ Chí Minh",
        district: "Thành phố Tân Uyên",
        ward: "Phường Bình Cơ",
      }),
      {
        province: "Thành phố Hồ Chí Minh",
        ward: "Phường Bình Cơ",
        converted: false,
      }
    );
    // Picker luu tinh dang rut gon "TP. Ho Chi Minh"; SPX batch_check
    // tu choi dang viet tat nay nen phai chuan hoa thanh ten day du.
    assert.deepEqual(
      convertLegacyAddress({
        province: "TP. Hồ Chí Minh",
        ward: "Phường Bình Cơ",
      }),
      {
        province: "Thành phố Hồ Chí Minh",
        ward: "Phường Bình Cơ",
        converted: false,
      }
    );
  });

  it("Binh Khanh / TP. Ho Chi Minh chuan hoa ten tinh day du cho SPX", () => {
    assert.deepEqual(
      convertLegacyAddress({ province: "TP. Hồ Chí Minh", ward: "Xã Bình Khánh" }),
      {
        province: "Thành phố Hồ Chí Minh",
        ward: "Xã Bình Khánh",
        converted: false,
      }
    );
  });

  it("dia chi moi dung thi giu nguyen", () => {
    assert.deepEqual(
      convertLegacyAddress({ province: "Thành phố Cần Thơ", ward: "Xã Thạnh Hòa" }),
      { province: "Thành phố Cần Thơ", ward: "Xã Thạnh Hòa", converted: false }
    );
  });

  it("tinh cu sap nhap Hai Duong -> Hai Phong", () => {
    const converted = convertLegacyAddress({
      province: "Hải Dương",
      district: "Huyện Nam Sách",
      ward: "Thị trấn Nam Sách",
    });
    assert.equal(converted?.province, "Thành phố Hải Phòng");
  });

  it("huyen mau thuan voi xa/tinh thi chan, khong bo qua huyen", () => {
    assert.throws(
      () =>
        convertLegacyAddress({
          province: "Hậu Giang",
          district: "Huyện Châu Thành",
          ward: "Xã Long Thạnh",
        }),
      AmbiguousLegacyAddressError
    );
    assert.throws(
      () =>
        convertLegacyAddress({
          province: "An Giang",
          district: "Huyện Châu Phú",
          ward: "Xã Phú Hội",
        }),
      AmbiguousLegacyAddressError
    );
  });

  it("xa cu bi chia cho nhieu xa moi thi chan, khong doan", () => {
    assert.throws(
      () =>
        convertLegacyAddress({
          province: "An Giang",
          district: "Huyện An Phú",
          ward: "Xã Phú Hội",
        }),
      AmbiguousLegacyAddressError
    );
  });
});

describe("assertSpxResolvedAddressMatches", () => {
  it("chan SPX tra xa trung ten o tinh khac", () => {
    assert.throws(
      () =>
        assertSpxResolvedAddressMatches(
          { province: "Thành phố Cần Thơ", ward: "Xã Thạnh Hòa" },
          { state: "Tỉnh An Giang", city: "Xã Long Thạnh" }
        ),
      /lệch tuyến/
    );
    assert.throws(
      () =>
        assertSpxResolvedAddressMatches(
          { province: "Thành phố Cần Thơ", ward: "Xã Thạnh Hòa" },
          { state: "Tỉnh Long An", city: "Xã Long Thạnh" }
        ),
      /lệch tuyến/
    );
    assert.throws(
      () =>
        assertSpxResolvedAddressMatches(
          { province: "Tỉnh Hưng Yên", ward: "Xã Yên Mỹ" },
          { state: "Thành phố Cần Thơ", city: "Xã Trung Hưng" }
        ),
      /lệch tuyến/
    );
  });

  it("cho qua khi tinh/xa khop", () => {
    assert.doesNotThrow(() =>
      assertSpxResolvedAddressMatches(
        { province: "Thành phố Cần Thơ", ward: "Xã Thạnh Hòa" },
        { state: "Thành phố Cần Thơ", city: "Xã Thạnh Hòa" }
      )
    );
  });
});
