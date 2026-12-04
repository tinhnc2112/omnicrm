"use client";

import React, { useState, useEffect } from "react";
import { X, Truck, ShieldCheck, CheckCircle2, Save } from "lucide-react";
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
  const [payer, setPayer] = useState<"SHOP" | "CUSTOMER">("SHOP");
  const [pickupShift, setPickupShift] = useState("MORNING");
  const [inspectionPolicy, setInspectionPolicy] = useState("VIEW_NOT_TRY");
  const [savedSuccess, setSavedSuccess] = useState(false);

  // Dia chi lay hang SPX (bat buoc de tao van don that): SPX can dia chi
  // nguoi gui de lay hang. Chi SPX moi hien muc nay; cac hang khac giu
  // nguyen cac truong cu. Luu that qua POST /api/spx action "save-config".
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
    if (!isOpen || carrierCode !== "SPX" || senderLoaded) return;
    setSenderLoaded(true);
    fetch("/api/spx", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "status" }),
    })
      .then((r) => r.json())
      .then((j) => {
        const s = j?.data?.spx?.sender;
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
        setSaveError("Chưa đủ địa chỉ lấy hàng: cần tên người gửi, SĐT, tỉnh, quận/huyện và số nhà/đường.");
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
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 1200);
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
                Thiết lập tài khoản kết nối, gói cước và quy định lấy hàng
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
            <span>Đã lưu thành công cấu hình đơn vị vận chuyển {carrierCode}!</span>
          </div>
        )}

        {/* Body (Theo chuẩn ảnh Cột 3, Ảnh 3 của Poscake) */}
        <div className="p-5 space-y-4 text-[13px] overflow-y-auto max-h-[75vh]">
          {/* API Token */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-[#6E6E73] block">API Token / Secret Key</label>
            <input
              type="password"
              defaultValue="ghn_prod_client_token_99182371a8"
              className="w-full h-10 px-3 border border-[#D2D2D7] rounded-lg bg-gray-50 font-mono text-[13px]"
            />
          </div>

          {/* Dia chi lay hang SPX — bat buoc de tao van don that. Chi hien
              khi cau hinh SPX. */}
          {carrierCode === "SPX" && (
            <div className="space-y-2 rounded-[12px] border border-[#D2D2D7] bg-[#F5F5F7]/60 p-3">
              <div>
                <p className="text-xs font-medium text-[#1D1D1F]">Địa chỉ lấy hàng (bắt buộc để tạo vận đơn SPX)</p>
                <p className="text-[11px] text-[#6E6E73]">
                  SPX cần địa chỉ người gửi để tới lấy hàng. Chưa nhập đủ thì đẩy đơn sang SPX sẽ báo lỗi, không tạo được vận đơn.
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

          {/* Shop ID */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-[#6E6E73] block mb-1">Mã Shop ID (Client ID)</label>
              <input
                type="text"
                defaultValue="SHOP_GV_1092"
                className="w-full p-2 border border-[#D2D2D7] rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-[#6E6E73] block mb-1">Gói dịch vụ mặc định</label>
              <select className="w-full h-10 px-3 border border-[#D2D2D7] rounded-lg bg-white text-[13px] font-medium">
                <option>Chuẩn (Tiết kiệm)</option>
                <option>Nhanh (Hỏa tốc)</option>
              </select>
            </div>
          </div>

          {/* Người trả cước */}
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

          {/* Quy định xem hàng */}
          <div>
            <label className="text-xs font-medium text-[#6E6E73] block mb-1">Quy định xem hàng khi giao</label>
            <select
              value={inspectionPolicy}
              onChange={(e) => setInspectionPolicy(e.target.value)}
              className="w-full h-10 px-3 border border-[#D2D2D7] rounded-lg bg-white text-[13px] font-medium"
            >
              <option value="VIEW_NOT_TRY">Cho xem hàng không cho thử</option>
              <option value="ALLOW_TRY">Cho thử hàng</option>
              <option value="NO_VIEW">Không cho xem hàng</option>
            </select>
          </div>

          {/* Kích thước mặc định */}
          <div>
            <label className="text-xs font-medium text-[#6E6E73] block mb-1.5">
              Kích thước gói hàng đóng gói mặc định (Dài x Rộng x Cao x Nặng)
            </label>
            <div className="grid grid-cols-4 gap-2 text-center">
              <div>
                <span className="text-xs text-gray-400 block mb-0.5">Dài (cm)</span>
                <input
                  type="number"
                  defaultValue={15}
                  className="w-full h-10 px-2 border border-[#D2D2D7] rounded-lg text-center font-medium text-[13px]"
                />
              </div>
              <div>
                <span className="text-xs text-gray-400 block mb-0.5">Rộng (cm)</span>
                <input
                  type="number"
                  defaultValue={10}
                  className="w-full h-10 px-2 border border-[#D2D2D7] rounded-lg text-center font-medium text-[13px]"
                />
              </div>
              <div>
                <span className="text-xs text-gray-400 block mb-0.5">Cao (cm)</span>
                <input
                  type="number"
                  defaultValue={8}
                  className="w-full h-10 px-2 border border-[#D2D2D7] rounded-lg text-center font-medium text-[13px]"
                />
              </div>
              <div>
                <span className="text-xs text-gray-400 block mb-0.5">Nặng (gram)</span>
                <input
                  type="number"
                  defaultValue={200}
                  className="w-full h-10 px-2 border border-[#D2D2D7] rounded-lg text-center font-medium text-[13px] text-[#424245]"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-gray-50 border-t border-[#D2D2D7] flex items-center justify-end space-x-2">
          <button
            onClick={onClose}
            className="h-9 px-4 bg-white border border-[#D2D2D7] rounded-lg text-[13px] font-medium text-[#424245] hover:bg-white"
          >
            Đóng
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white font-medium text-[13px] rounded-lg shadow-none flex items-center space-x-1.5 disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? "Đang lưu..." : "Lưu cấu hình"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
