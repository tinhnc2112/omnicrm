"use client";

import React, { useState } from "react";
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

  if (!isOpen) return null;

  const handleSave = () => {
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 1200);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden w-full max-w-xl flex flex-col">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-gray-200 flex items-center justify-between bg-gray-50/70">
          <div className="flex items-center space-x-2.5">
            <span className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm">
              <Truck className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm font-extrabold text-gray-900">
                CẤU HÌNH ĐỐI TÁC VẬN CHUYỂN ({carrierCode})
              </h2>
              <p className="text-[11px] text-gray-500">
                Thiết lập tài khoản kết nối, gói cước và quy định lấy hàng
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        {savedSuccess && (
          <div className="bg-emerald-600 text-white px-4 py-2 text-xs font-bold flex items-center space-x-2 animate-in slide-in-from-top">
            <CheckCircle2 className="w-4 h-4 text-emerald-200" />
            <span>Đã lưu thành công cấu hình đơn vị vận chuyển {carrierCode}!</span>
          </div>
        )}

        {/* Body (Theo chuẩn ảnh Cột 3, Ảnh 3 của Poscake) */}
        <div className="p-5 space-y-4 text-xs overflow-y-auto max-h-[75vh]">
          {/* API Token */}
          <div className="space-y-1">
            <label className="font-bold text-gray-700 block">API Token / Secret Key</label>
            <input
              type="password"
              defaultValue="ghn_prod_client_token_99182371a8"
              className="w-full p-2 border border-gray-200 rounded-lg bg-gray-50 font-mono text-xs"
            />
          </div>

          {/* Shop ID */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-gray-700 block mb-1">Mã Shop ID (Client ID)</label>
              <input
                type="text"
                defaultValue="SHOP_GV_1092"
                className="w-full p-2 border border-gray-200 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="font-bold text-gray-700 block mb-1">Gói dịch vụ mặc định</label>
              <select className="w-full p-2 border border-gray-200 rounded-lg bg-white font-medium">
                <option>Chuẩn (Tiết kiệm)</option>
                <option>Nhanh (Hỏa tốc)</option>
              </select>
            </div>
          </div>

          {/* Người trả cước */}
          <div>
            <label className="font-bold text-gray-700 block mb-1.5">Người trả cước vận chuyển</label>
            <div className="grid grid-cols-2 gap-2">
              <label
                className={`p-2.5 rounded-xl border flex items-center space-x-2 cursor-pointer transition-all ${
                  payer === "SHOP"
                    ? "bg-blue-50 border-blue-600 ring-1 ring-blue-500/20"
                    : "bg-white border-gray-200"
                }`}
              >
                <input
                  type="radio"
                  name="payer"
                  checked={payer === "SHOP"}
                  onChange={() => setPayer("SHOP")}
                  className="text-blue-600"
                />
                <span className="font-bold text-gray-800">Shop trả cước (Cộng vào công nợ)</span>
              </label>

              <label
                className={`p-2.5 rounded-xl border flex items-center space-x-2 cursor-pointer transition-all ${
                  payer === "CUSTOMER"
                    ? "bg-blue-50 border-blue-600 ring-1 ring-blue-500/20"
                    : "bg-white border-gray-200"
                }`}
              >
                <input
                  type="radio"
                  name="payer"
                  checked={payer === "CUSTOMER"}
                  onChange={() => setPayer("CUSTOMER")}
                  className="text-blue-600"
                />
                <span className="font-bold text-gray-800">Khách nhận trả cước</span>
              </label>
            </div>
          </div>

          {/* Quy định xem hàng */}
          <div>
            <label className="font-bold text-gray-700 block mb-1">Quy định xem hàng khi giao</label>
            <select
              value={inspectionPolicy}
              onChange={(e) => setInspectionPolicy(e.target.value)}
              className="w-full p-2 border border-gray-200 rounded-lg bg-white font-semibold"
            >
              <option value="VIEW_NOT_TRY">Cho xem hàng không cho thử</option>
              <option value="ALLOW_TRY">Cho thử hàng</option>
              <option value="NO_VIEW">Không cho xem hàng</option>
            </select>
          </div>

          {/* Kích thước mặc định */}
          <div>
            <label className="font-bold text-gray-700 block mb-1.5">
              Kích thước gói hàng đóng gói mặc định (Dài x Rộng x Cao x Nặng)
            </label>
            <div className="grid grid-cols-4 gap-2 text-center">
              <div>
                <span className="text-[10px] text-gray-400 block mb-0.5">Dài (cm)</span>
                <input
                  type="number"
                  defaultValue={15}
                  className="w-full p-1.5 border border-gray-200 rounded-lg text-center font-bold"
                />
              </div>
              <div>
                <span className="text-[10px] text-gray-400 block mb-0.5">Rộng (cm)</span>
                <input
                  type="number"
                  defaultValue={10}
                  className="w-full p-1.5 border border-gray-200 rounded-lg text-center font-bold"
                />
              </div>
              <div>
                <span className="text-[10px] text-gray-400 block mb-0.5">Cao (cm)</span>
                <input
                  type="number"
                  defaultValue={8}
                  className="w-full p-1.5 border border-gray-200 rounded-lg text-center font-bold"
                />
              </div>
              <div>
                <span className="text-[10px] text-gray-400 block mb-0.5">Nặng (gram)</span>
                <input
                  type="number"
                  defaultValue={200}
                  className="w-full p-1.5 border border-gray-200 rounded-lg text-center font-bold text-blue-600"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-gray-50 border-t border-gray-200 flex items-center justify-end space-x-2">
          <button
            onClick={onClose}
            className="px-4 py-2 border border-gray-200 rounded-lg text-xs font-semibold text-gray-600 hover:bg-white"
          >
            Đóng
          </button>
          <button
            onClick={handleSave}
            className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg shadow-sm flex items-center space-x-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Lưu cấu hình</span>
          </button>
        </div>
      </div>
    </div>
  );
}
