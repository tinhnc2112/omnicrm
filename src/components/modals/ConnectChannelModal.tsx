"use client";

import React, { useState } from "react";
import {
  X,
  QrCode,
  ShoppingBag,
  PhoneCall,
  CheckCircle2,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  AlertCircle,
  Smartphone,
} from "lucide-react";

interface ConnectChannelModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnected?: (channelName: string) => void;
}

export function ConnectChannelModal({ isOpen, onClose, onConnected }: ConnectChannelModalProps) {
  const [selectedPlatform, setSelectedPlatform] = useState<
    "FACEBOOK" | "INSTAGRAM" | "TIKTOK" | "ZALO" | "SHOPEE" | "LAZADA" | "HOTLINE"
  >("ZALO");

  const [qrTimer, setQrTimer] = useState(120);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectSuccess, setConnectSuccess] = useState<string | null>(null);

  if (!isOpen) return null;

  const platforms = [
    { id: "FACEBOOK", label: "Facebook", icon: "📘", badge: "Phổ biến", color: "text-blue-600" },
    { id: "INSTAGRAM", label: "Instagram", icon: "📸", color: "text-pink-600" },
    { id: "TIKTOK", label: "TikTok Shop", icon: "🎵", color: "text-neutral-900" },
    { id: "ZALO", label: "Zalo OA", icon: "💬", badge: "Khuyên dùng", color: "text-sky-600" },
    { id: "SHOPEE", label: "Shopee", icon: "🛍️", color: "text-orange-500" },
    { id: "LAZADA", label: "Lazada", icon: "📦", color: "text-indigo-600" },
    { id: "HOTLINE", label: "Tổng đài Call", icon: "📞", color: "text-emerald-600" },
  ];

  const handleSimulateConnect = (name: string) => {
    setIsConnecting(true);
    setTimeout(() => {
      setIsConnecting(false);
      setConnectSuccess(`Đã kết nối thành công: ${name}`);
      if (onConnected) onConnected(name);
      setTimeout(() => {
        setConnectSuccess(null);
        onClose();
      }, 1500);
    }, 1200);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden border border-gray-100 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-gray-200 flex items-center justify-between bg-gray-50/70">
          <div className="flex items-center space-x-2">
            <span className="w-8 h-8 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-base">
              ⚡
            </span>
            <div>
              <h2 className="text-sm font-extrabold text-gray-900">
                Thêm Kênh Bán Hàng & Kết Nối Đa Kênh
              </h2>
              <p className="text-[11px] text-gray-500">
                Đồng bộ tin nhắn, bình luận và đơn hàng từ Facebook, Zalo, TikTok, Shopee về một nơi
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Success toast if any */}
        {connectSuccess && (
          <div className="bg-emerald-600 text-white px-4 py-2 text-xs font-bold flex items-center space-x-2 animate-in slide-in-from-top">
            <CheckCircle2 className="w-4 h-4 text-emerald-200" />
            <span>{connectSuccess}</span>
          </div>
        )}

        {/* Modal Body: Left sidebar platforms + Right QR/OAuth */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left Column: Platform selection */}
          <div className="w-56 bg-gray-50/70 border-r border-gray-200 p-2.5 space-y-1 overflow-y-auto">
            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider px-2 block mb-1">
              Chọn nền tảng
            </span>
            {platforms.map((p) => {
              const isSelected = selectedPlatform === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => setSelectedPlatform(p.id as any)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition-all ${
                    isSelected
                      ? "bg-blue-600 text-white shadow-xs"
                      : "text-gray-700 hover:bg-gray-200/60"
                  }`}
                >
                  <div className="flex items-center space-x-2.5">
                    <span className="text-base">{p.icon}</span>
                    <span>{p.label}</span>
                  </div>
                  {p.badge && (
                    <span
                      className={`text-[9px] px-1.5 py-0.2 rounded-full font-extrabold ${
                        isSelected
                          ? "bg-white text-blue-700"
                          : "bg-blue-100 text-blue-700"
                      }`}
                    >
                      {p.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Right Column: Platform Connection View */}
          <div className="flex-1 p-6 overflow-y-auto flex flex-col justify-between">
            {/* ZALO OA QR SCAN (Như ảnh Cột 3, Ảnh 4) */}
            {selectedPlatform === "ZALO" && (
              <div className="space-y-4">
                <div className="border-b border-gray-100 pb-3">
                  <div className="flex items-center space-x-2">
                    <span className="text-xl">💬</span>
                    <h3 className="text-sm font-extrabold text-gray-900">
                      KẾT NỐI ZALO OFFICIAL ACCOUNT (OA)
                    </h3>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Quét mã QR bằng ứng dụng Zalo của Quản trị viên để đồng bộ tin nhắn
                  </p>
                </div>

                <div className="flex flex-col md:flex-row items-center gap-6 py-2">
                  {/* QR Box */}
                  <div className="relative p-3 bg-white border-2 border-dashed border-sky-300 rounded-2xl shadow-sm flex flex-col items-center">
                    <div className="w-44 h-44 bg-slate-900 rounded-xl p-2.5 flex items-center justify-center relative overflow-hidden group">
                      {/* SVG Stylized QR Code */}
                      <svg viewBox="0 0 100 100" className="w-full h-full fill-white">
                        <rect x="10" y="10" width="25" height="25" />
                        <rect x="15" y="15" width="15" height="15" fill="#0f172a" />
                        <rect x="18" y="18" width="9" height="9" fill="white" />
                        <rect x="65" y="10" width="25" height="25" />
                        <rect x="70" y="15" width="15" height="15" fill="#0f172a" />
                        <rect x="73" y="18" width="9" height="9" fill="white" />
                        <rect x="10" y="65" width="25" height="25" />
                        <rect x="15" y="70" width="15" height="15" fill="#0f172a" />
                        <rect x="18" y="73" width="9" height="9" fill="white" />
                        <rect x="42" y="15" width="8" height="8" />
                        <rect x="42" y="30" width="12" height="6" />
                        <rect x="40" y="42" width="20" height="20" />
                        <rect x="45" y="47" width="10" height="10" fill="#0f172a" />
                        <rect x="68" y="45" width="10" height="8" />
                        <rect x="20" y="45" width="12" height="10" />
                        <rect x="65" y="65" width="10" height="10" />
                        <rect x="78" y="78" width="12" height="12" />
                      </svg>
                      {/* Center Zalo icon */}
                      <div className="absolute inset-0 flex items-center justify-center">
                        <span className="w-8 h-8 rounded-full bg-[#0068FF] text-white font-black text-sm flex items-center justify-center shadow-lg border-2 border-white">
                          Z
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center space-x-1.5 text-[11px] text-gray-500 font-semibold mt-2.5">
                      <RefreshCw className="w-3 h-3 text-sky-600 animate-spin" />
                      <span>Hết hạn sau <strong>{qrTimer}s</strong></span>
                    </div>
                  </div>

                  {/* Instruction Steps */}
                  <div className="flex-1 space-y-3 text-xs text-gray-700">
                    <div className="flex items-start space-x-2.5">
                      <span className="w-5 h-5 rounded-full bg-sky-100 text-sky-800 font-bold text-[11px] flex items-center justify-center shrink-0">
                        1
                      </span>
                      <span>Mở ứng dụng <strong>Zalo</strong> trên điện thoại thông minh của bạn.</span>
                    </div>

                    <div className="flex items-start space-x-2.5">
                      <span className="w-5 h-5 rounded-full bg-sky-100 text-sky-800 font-bold text-[11px] flex items-center justify-center shrink-0">
                        2
                      </span>
                      <span>
                        Chuyển sang tab <strong>Tin nhắn</strong> hoặc <strong>Khám phá</strong>, chọn biểu tượng <strong>Quét mã QR</strong> ở góc trên bên phải.
                      </span>
                    </div>

                    <div className="flex items-start space-x-2.5">
                      <span className="w-5 h-5 rounded-full bg-sky-100 text-sky-800 font-bold text-[11px] flex items-center justify-center shrink-0">
                        3
                      </span>
                      <span>
                        Hướng camera về mã QR trên màn hình và xác nhận cấp quyền truy cập tin nhắn Zalo OA.
                      </span>
                    </div>

                    <div className="pt-2">
                      <button
                        onClick={() => handleSimulateConnect("Gia Vị Nhà Bếp Zalo OA")}
                        disabled={isConnecting}
                        className="w-full py-2 bg-[#0068FF] hover:bg-sky-700 text-white font-bold rounded-lg shadow-sm flex items-center justify-center space-x-1.5 transition-all cursor-pointer"
                      >
                        <Smartphone className="w-4 h-4" />
                        <span>{isConnecting ? "Đang xác thực..." : "Xác nhận quét mã xong (Thử nghiệm)"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* FACEBOOK FANPAGE OAUTH */}
            {selectedPlatform === "FACEBOOK" && (
              <div className="space-y-4">
                <div className="border-b border-gray-100 pb-3">
                  <div className="flex items-center space-x-2">
                    <span className="text-xl">📘</span>
                    <h3 className="text-sm font-extrabold text-gray-900">
                      KẾT NỐI FACEBOOK FANPAGE (OAUTH 2.0)
                    </h3>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Đăng nhập tài khoản Facebook để cấp quyền quản lý tin nhắn và bài viết Fanpage
                  </p>
                </div>

                <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 space-y-2.5 text-xs text-blue-900">
                  <p className="font-bold flex items-center space-x-1.5">
                    <ShieldCheck className="w-4 h-4 text-blue-600" />
                    <span>Quyền hạn hệ thống yêu cầu:</span>
                  </p>
                  <ul className="list-disc pl-5 space-y-1 text-gray-700 text-[11px]">
                    <li>Đọc và trả lời tin nhắn từ khách hàng (pages_messaging)</li>
                    <li>Đọc danh sách Fanpage bạn đang quản trị (pages_show_list)</li>
                    <li>Đăng ký Webhook nhận tin nhắn real-time (pages_manage_metadata)</li>
                  </ul>
                </div>

                <button
                  onClick={() => handleSimulateConnect("Gia Vị Sạch Việt Nam (Official)")}
                  disabled={isConnecting}
                  className="w-full py-3 bg-[#1877F2] hover:bg-blue-700 text-white font-extrabold rounded-xl shadow-md flex items-center justify-center space-x-2 transition-all cursor-pointer text-sm"
                >
                  <span className="w-5 h-5 rounded-full bg-white text-[#1877F2] font-black text-xs flex items-center justify-center">f</span>
                  <span>{isConnecting ? "Đang kết nối Facebook..." : "Tiếp tục dưới tên Nguyễn Hoàng (Facebook)"}</span>
                </button>
              </div>
            )}

            {/* TIKTOK / SHOPEE / OTHERS */}
            {selectedPlatform !== "ZALO" && selectedPlatform !== "FACEBOOK" && (
              <div className="space-y-4 text-center py-6">
                <span className="text-4xl block mb-2">
                  {platforms.find((p) => p.id === selectedPlatform)?.icon}
                </span>
                <h3 className="text-sm font-extrabold text-gray-900">
                  Kết nối sàn thương mại điện tử {selectedPlatform}
                </h3>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  Tự động đồng bộ tin nhắn trò chuyện và trạng thái đơn hàng từ sàn về Pancake & Poscake.
                </p>
                <button
                  onClick={() => handleSimulateConnect(`Shop ${selectedPlatform} Chính Hãng`)}
                  className="px-5 py-2.5 bg-gray-900 hover:bg-black text-white font-bold rounded-xl text-xs shadow-sm"
                >
                  Ủy quyền tài khoản {selectedPlatform}
                </button>
              </div>
            )}

            {/* Footer tips */}
            <div className="pt-4 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-400">
              <span className="flex items-center space-x-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>Bảo mật chuẩn Meta Business Partner & Zalo OpenAPI</span>
              </span>
              <button onClick={onClose} className="hover:text-gray-600 font-semibold">
                Đóng
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
