"use client";

import React, { useState, useEffect } from "react";
import { X, Truck, CheckCircle2, Save } from "lucide-react";
import { CarrierProvider } from "@/types";

interface CarrierConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  carrierCode?: CarrierProvider;
}

export function CarrierConfigModal({
  isOpen,
  onClose,
  carrierCode = "GHN",
}: CarrierConfigModalProps) {
  const [payer, setPayer] = useState<"SHOP" | "CUSTOMER">("CUSTOMER");
  const [savedSuccess, setSavedSuccess] = useState(false);

  // Địa chỉ kho/lấy hàng SPX lưu riêng qua POST /api/spx action
  // "save-config", tách khỏi địa chỉ in trên nhãn và kho GV01.
  const [sender, setSender] = useState({
    name: "",
    phone: "",
    state: "",
    city: "",
    district: "",
    detailAddress: "",
  });
  const [senderLoaded, setSenderLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    if (!isOpen) {
      setSenderLoaded(false);
      setSavedSuccess(false);
      setSaveError("");
      return;
    }
    if (carrierCode !== "SPX" || senderLoaded) return;
    setSenderLoaded(true);
    fetch("/api/spx", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "status" }),
    })
      .then((r) => r.json())
      .then((j) => {
        const s = j?.data?.spx?.sender;
        // Nap ca nguoi tra cuoc da luu, khong de mac dinh ghi de khi luu.
        if (j?.data?.spx?.payer === "SHOP" || j?.data?.spx?.payer === "CUSTOMER") {
          setPayer(j.data.spx.payer);
        }
        if (s) {
          setSender({
            name: s.name || "",
            phone: s.phone || "",
            state: s.state || "",
            city: s.city || "",
            district: s.district || "",
            detailAddress: s.detailAddress || "",
          });
        }
      })
      .catch(() => {});
  }, [isOpen, carrierCode, senderLoaded]);

  if (!isOpen) return null;

  const senderMissing =
    carrierCode === "SPX" &&
    (!sender.name.trim() || !sender.phone.trim() || !sender.state.trim() || !sender.city.trim() || !sender.detailAddress.trim());

  const handleSave = async () => {
    // SPX: luu that dia chi lay hang; thieu thi bao loi, khong dong modal.
    if (carrierCode === "SPX") {
      if (senderMissing) {
        setSaveError("Chưa đủ địa chỉ kho/lấy hàng SPX: cần tên người gửi, SĐT, tỉnh, quận/huyện và số nhà/đường.");
        return;
      }
      setSaving(true);
      setSaveError("");
      try {
        const res = await fetch("/api/spx", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "save-config", sender, payer }),
        });
        const j = await res.json().catch(() => null);
        if (!res.ok || !j?.success) {
          setSaveError(j?.error || "Không lưu được cấu hình SPX.");
          return;
        }
        setSavedSuccess(true);
        setTimeout(() => {
          setSavedSuccess(false);
          onClose();
        }, 1200);
      } catch {
        setSaveError("Lỗi kết nối máy chủ, chưa lưu được.");
      } finally {
        setSaving(false);
      }
      return;
    }
    // Hang chua co ket noi that: khong bao luu thanh cong gia.
    setSaveError(
      `Kết nối ${carrierCode} chưa triển khai trong OmniCRM nên chưa lưu cấu hình nào.`
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-[18px] shadow-none-2xl border border-[#D2D2D7] overflow-hidden w-full max-w-xl flex flex-col">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#D2D2D7] flex items-center justify-between bg-gray-50/70">
          <div className="flex items-center space-x-2.5">
            <span className="w-8 h-8 rounded-lg bg-[#0071E3] text-white flex items-center justify-center font-medium text-[13px]">
              <Truck className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-base font-medium text-[#1D1D1F]">
                CẤU HÌNH ĐỐI TÁC VẬN CHUYỂN ({carrierCode})
              </h2>
              <p className="text-xs text-gray-500">
                {carrierCode === "SPX"
                  ? "Địa chỉ kho/lấy hàng và người trả cước SPX"
                  : "Kết nối hãng này chưa triển khai"}
              </p>
            </div>
          </div>
          <button onClick={onClose} title="Đóng" className="w-9 h-9 flex items-center justify-center text-gray-400 hover:text-gray-700 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        {savedSuccess && (
          <div className="bg-emerald-600 text-white px-4 py-2 text-[13px] font-medium flex items-center space-x-2 animate-in slide-in-from-top">
            <CheckCircle2 className="w-4 h-4 text-emerald-200" />
            <span>Đã lưu địa chỉ lấy hàng và người trả cước SPX.</span>
          </div>
        )}

        {/* Body (Theo chuẩn ảnh Cột 3, Ảnh 3 của Poscake) */}
        <div className="p-5 space-y-4 text-[13px] overflow-y-auto max-h-[75vh]">
          {carrierCode !== "SPX" && (
            <div className="rounded-[12px] border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-900" role="status">
              Kết nối {carrierCode} chưa triển khai trong OmniCRM: chưa có
              API Token, mã shop hay cấu hình lấy hàng nào được lưu cho
              hãng này. Hiện chỉ SPX có cấu hình thật.
              {saveError && <p className="mt-1 text-red-700">{saveError}</p>}
            </div>
          )}
          {/* Dia chi lay hang SPX — bat buoc de tao van don that. Chi hien
              khi cau hinh SPX. */}
          {carrierCode === "SPX" && (
            <div className="space-y-2 rounded-[12px] border border-[#D2D2D7] bg-[#F5F5F7]/60 p-3">
              <div>
                <p className="text-xs font-medium text-[#1D1D1F]">Địa chỉ kho/lấy hàng SPX</p>
                <p className="text-[11px] text-[#6E6E73]">
                  Đây là địa chỉ SPX dùng để lấy hàng/tính phí/đẩy đơn. Địa chỉ in trên nhãn là cấu hình riêng trong Cài đặt mẫu nhãn SPX.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-medium text-[#6E6E73] block mb-1">Tên người gửi *</label>
                  <input
                    type="text"
                    value={sender.name}
                    onChange={(e) => setSender({ ...sender, name: e.target.value })}
                    placeholder="VD: Nguyễn Văn Tình"
                    className="w-full h-10 px-3 border border-[#D2D2D7] rounded-lg bg-white text-[13px]"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#6E6E73] block mb-1">SĐT người gửi *</label>
                  <input
                    type="tel"
                    value={sender.phone}
                    onChange={(e) => setSender({ ...sender, phone: e.target.value })}
                    placeholder="VD: 0342211292"
                    className="w-full h-10 px-3 border border-[#D2D2D7] rounded-lg bg-white text-[13px]"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#6E6E73] block mb-1">Tỉnh / Thành phố *</label>
                  <input
                    type="text"
                    value={sender.state}
                    onChange={(e) => setSender({ ...sender, state: e.target.value })}
                    placeholder="VD: Hải Phòng"
                    className="w-full h-10 px-3 border border-[#D2D2D7] rounded-lg bg-white text-[13px]"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#6E6E73] block mb-1">Quận / Huyện *</label>
                  <input
                    type="text"
                    value={sender.city}
                    onChange={(e) => setSender({ ...sender, city: e.target.value })}
                    placeholder="VD: Tứ Kỳ"
                    className="w-full h-10 px-3 border border-[#D2D2D7] rounded-lg bg-white text-[13px]"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#6E6E73] block mb-1">Phường / Xã</label>
                  <input
                    type="text"
                    value={sender.district}
                    onChange={(e) => setSender({ ...sender, district: e.target.value })}
                    placeholder="VD: Tân Kỳ"
                    className="w-full h-10 px-3 border border-[#D2D2D7] rounded-lg bg-white text-[13px]"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#6E6E73] block mb-1">Số nhà, đường *</label>
                  <input
                    type="text"
                    value={sender.detailAddress}
                    onChange={(e) => setSender({ ...sender, detailAddress: e.target.value })}
                    placeholder="VD: Đội 3, Thôn Nghi Khê"
                    className="w-full h-10 px-3 border border-[#D2D2D7] rounded-lg bg-white text-[13px]"
                  />
                </div>
              </div>
              {saveError && (
                <p className="text-xs text-red-600">{saveError}</p>
              )}
            </div>
          )}

          {carrierCode === "SPX" && (
          <div>
            <label className="text-xs font-medium text-[#6E6E73] block mb-1.5">Người trả cước vận chuyển</label>
            <div className="grid grid-cols-2 gap-2">
              <label
                className={`p-2.5 rounded-[18px] border flex items-center space-x-2 cursor-pointer transition-all ${
                  payer === "SHOP"
                    ? "bg-[#F5F5F7] border-blue-600 ring-1 ring-blue-500/20"
                    : "bg-white border-[#D2D2D7]"
                }`}
              >
                <input
                  type="radio"
                  name="payer"
                  checked={payer === "SHOP"}
                  onChange={() => setPayer("SHOP")}
                  className="text-[#424245]"
                />
                <span className="text-[13px] font-medium text-[#1D1D1F]">Shop trả cước (Cộng vào công nợ)</span>
              </label>

              <label
                className={`p-2.5 rounded-[18px] border flex items-center space-x-2 cursor-pointer transition-all ${
                  payer === "CUSTOMER"
                    ? "bg-[#F5F5F7] border-blue-600 ring-1 ring-blue-500/20"
                    : "bg-white border-[#D2D2D7]"
                }`}
              >
                <input
                  type="radio"
                  name="payer"
                  checked={payer === "CUSTOMER"}
                  onChange={() => setPayer("CUSTOMER")}
                  className="text-[#424245]"
                />
                <span className="text-[13px] font-medium text-[#1D1D1F]">Khách nhận trả cước</span>
              </label>
            </div>
          </div>

          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-gray-50 border-t border-[#D2D2D7] flex items-center justify-end space-x-2">
          <button
            onClick={onClose}
            className="h-9 px-4 bg-white border border-[#D2D2D7] rounded-lg text-[13px] font-medium text-[#424245] hover:bg-white"
          >
            Đóng
          </button>
          {carrierCode === "SPX" && (
          <button
            onClick={handleSave}
            disabled={saving}
            className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white font-medium text-[13px] rounded-lg shadow-none flex items-center space-x-1.5 disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? "Đang lưu..." : "Lưu cấu hình SPX"}</span>
          </button>
          )}
        </div>
      </div>
    </div>
  );
}
