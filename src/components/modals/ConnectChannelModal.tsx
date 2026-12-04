"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  X,
  Zap,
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

function ChannelIcon({
  id,
  tileClassName = "w-6 h-6 rounded-[7px]",
  glyphTextClassName = "text-[13px]",
  zaloTextClassName = "text-[8px]",
}: {
  id: string;
  tileClassName?: string;
  glyphTextClassName?: string;
  zaloTextClassName?: string;
}) {
  const base = `flex items-center justify-center shrink-0 overflow-hidden ${tileClassName}`;
  if (id === "FACEBOOK") {
    return (
      <span className={`${base} bg-[#1877F2] text-white font-bold leading-none translate-y-[1px] ${glyphTextClassName}`}>
        f
      </span>
    );
  }
  if (id === "INSTAGRAM") {
    return (
      <span className={base}>
        <svg viewBox="0 0 24 24" className="w-full h-full">
          <defs>
            <linearGradient id="ig-grad" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#feda75" />
              <stop offset="25%" stopColor="#fa7e1e" />
              <stop offset="50%" stopColor="#d62976" />
              <stop offset="75%" stopColor="#962fbf" />
              <stop offset="100%" stopColor="#4f5bd5" />
            </linearGradient>
          </defs>
          <rect width="24" height="24" rx="6" fill="url(#ig-grad)" />
          <rect x="5" y="5" width="14" height="14" rx="4" fill="none" stroke="white" strokeWidth="1.6" />
          <circle cx="12" cy="12" r="3.2" fill="none" stroke="white" strokeWidth="1.6" />
          <circle cx="17" cy="7" r="1.1" fill="white" />
        </svg>
      </span>
    );
  }
  if (id === "TIKTOK") {
    return (
      <span className={`${base} bg-black`}>
        <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
          <ellipse cx="9.5" cy="17" rx="2.6" ry="2.1" fill="white" />
          <rect x="11.4" y="4.5" width="1.7" height="12.5" rx="0.85" fill="white" />
          <path d="M13.1 4.5 C 15.5 5.5, 16.5 7, 16 9.5" stroke="white" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      </span>
    );
  }
  if (id === "ZALO") {
    return (
      <span className={`${base} bg-[#0068FF] text-white font-bold tracking-tight leading-none ${zaloTextClassName}`}>
        Zalo
      </span>
    );
  }
  if (id === "SHOPEE") {
    return (
      <span className={`${base} bg-[#EE4D2D]`}>
        <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
          <path d="M8 9h8l-0.8 11H8.8L8 9z" fill="white" />
          <path d="M10 9V7.5a2 2 0 0 1 4 0V9" stroke="white" strokeWidth="1.5" />
        </svg>
      </span>
    );
  }
  return null;
}

export function ConnectChannelModal({ isOpen, onClose, onConnected }: ConnectChannelModalProps) {
  const [selectedPlatform, setSelectedPlatform] = useState<
    "FACEBOOK" | "INSTAGRAM" | "TIKTOK" | "ZALO" | "SHOPEE"
  >("ZALO");

  const [qrTimer, setQrTimer] = useState(120);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectSuccess, setConnectSuccess] = useState<string | null>(null);

  // --- Zalo ca nhan THAT (qua sidecar o cong 3839) ---
  // Khong dung handleSimulateConnect cho Zalo nua: ma QR la that, trang thai
  // lay tu /api/zalo/status (poll 2s). Kenh luu id co dinh "zalo-personal"
  // de khop channelId cua hoi thoai Zalo trong zaloStore.ts.
  const [zaloPhase, setZaloPhase] = useState<
    "idle" | "starting" | "qr" | "scanned" | "connected" | "expired" | "error" | "offline"
  >("idle");
  const [zaloError, setZaloError] = useState("");
  const [zaloName, setZaloName] = useState("");
  const [zaloQrKey, setZaloQrKey] = useState(0);
  const zaloQrAtRef = useRef<string | null>(null);
  const zaloChannelSavedRef = useRef(false);
  const zaloPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  async function ensureZaloChannel(uid: string, name: string) {
    if (zaloChannelSavedRef.current) return;
    zaloChannelSavedRef.current = true;
    try {
      const listRes = await fetch("/api/channels");
      const list = await listRes.json().catch(() => ({}));
      const exists =
        Array.isArray(list.data) &&
        list.data.some(
          (c: any) =>
            c.id === "zalo-personal" ||
            (c.platform === "ZALO" && c.externalId === uid)
        );
      if (exists) return;
      await fetch("/api/channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ADD",
          id: "zalo-personal",
          // Khong mac dinh so dien thoai: ten hien theo tai khoan vua quet.
          name: name || "Zalo cá nhân",
          externalId: uid || name || "zalo-personal",
          platform: "ZALO",
        }),
      });
    } catch {
      // Kenh se duoc tao lai o lan mo modal sau.
    }
  }

  async function pollZaloStatus() {
    try {
      const res = await fetch("/api/zalo/status", { cache: "no-store" });
      const s = await res.json().catch(() => ({}));
      if (!s.sidecarUp) {
        setZaloPhase("offline");
        setZaloError(s.lastError || "Sidecar Zalo chưa chạy");
        return;
      }
      if (s.status === "connected" && s.account) {
        setZaloName(s.account.name || "");
        setZaloPhase("connected");
        await ensureZaloChannel(String(s.account.uid || ""), s.account.name || "");
        setConnectSuccess(`Đã kết nối thành công: ${s.account.name || "Zalo cá nhân"}`);
        if (onConnected) onConnected(s.account.name || "Zalo cá nhân");
        // Khong tu dong dong modal nua — de anh tu bam Dong khi xem xong.
        return;
      }
      if (s.status === "qr_waiting") {
        setZaloPhase("qr");
        if (s.qrAt && s.qrAt !== zaloQrAtRef.current) {
          zaloQrAtRef.current = s.qrAt;
          setZaloQrKey((k) => k + 1);
        }
        if (s.qrAt) {
          // Ma QR cua Zalo het han sau ~100s.
          setQrTimer(Math.max(0, 100 - Math.floor((Date.now() - new Date(s.qrAt).getTime()) / 1000)));
        }
        return;
      }
      if (s.status === "scanned") {
        setZaloPhase("scanned");
        if (s.scannedBy?.display_name) setZaloName(s.scannedBy.display_name);
        return;
      }
      if (s.status === "qr_expired") {
        setZaloPhase("expired");
        return;
      }
      if (s.status === "error") {
        setZaloPhase("error");
        setZaloError(s.lastError || "Lỗi kết nối Zalo");
        return;
      }
      setZaloPhase("starting");
    } catch {
      setZaloPhase("offline");
      setZaloError("Không gọi được sidecar Zalo");
    }
  }

  async function startZaloLogin() {
    setZaloPhase("starting");
    setZaloError("");
    try {
      const res = await fetch("/api/zalo/login", { method: "POST" });
      if (!res.ok) {
        setZaloPhase("offline");
        setZaloError("Sidecar Zalo chưa chạy — mở start-zalo-sidecar.bat rồi thử lại");
        return;
      }
    } catch {
      setZaloPhase("offline");
      setZaloError("Không gọi được sidecar Zalo");
      return;
    }
    await pollZaloStatus();
  }

  useEffect(() => {
    if (!isOpen || selectedPlatform !== "ZALO") return;
    zaloChannelSavedRef.current = false;
    zaloQrAtRef.current = null;
    startZaloLogin();
    zaloPollRef.current = setInterval(() => {
      pollZaloStatus();
    }, 2000);
    return () => {
      if (zaloPollRef.current) clearInterval(zaloPollRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, selectedPlatform]);

  if (!isOpen) return null;

  const platforms = [
    { id: "FACEBOOK", label: "Facebook", badge: "Phổ biến" },
    { id: "INSTAGRAM", label: "Instagram" },
    { id: "TIKTOK", label: "TikTok Shop" },
    { id: "ZALO", label: "Zalo cá nhân", badge: "Khuyên dùng" },
    { id: "SHOPEE", label: "Shopee" },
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
      <div className="bg-white rounded-[18px] shadow-none-2xl w-full max-w-3xl overflow-hidden border border-slate-100 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#D2D2D7] flex items-center justify-between bg-gray-50/70">
          <div className="flex items-center space-x-2">
            <span className="w-8 h-8 rounded-lg bg-[#F5F5F7] text-[#424245] flex items-center justify-center font-medium text-base">
              <Zap className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-base font-medium text-[#1D1D1F]">
                Thêm Kênh Bán Hàng & Kết Nối Đa Kênh
              </h2>
              <p className="text-xs text-gray-500">
                Đồng bộ tin nhắn, bình luận và đơn hàng từ Facebook, Zalo, TikTok, Shopee về một nơi
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            title="Đóng"
            className="w-9 h-9 flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Success toast if any */}
        {connectSuccess && (
          <div className="bg-emerald-600 text-white px-4 py-2 text-[13px] font-medium flex items-center space-x-2 animate-in slide-in-from-top">
            <CheckCircle2 className="w-4 h-4 text-emerald-200" />
            <span>{connectSuccess}</span>
          </div>
        )}

        {/* Modal Body: Left sidebar platforms + Right QR/OAuth */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left Column: Platform selection */}
          <div className="w-56 bg-gray-50/70 border-r border-[#D2D2D7] p-2.5 space-y-1 overflow-y-auto">
            <span className="text-xs font-medium text-[#6E6E73] uppercase tracking-wider px-2 block mb-1">
              Chọn nền tảng
            </span>
            {platforms.map((p) => {
              const isSelected = selectedPlatform === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => setSelectedPlatform(p.id as any)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-[13px] font-medium flex items-center justify-between transition-all ${
                    isSelected
                      ? "bg-[#F5F5F7] text-[#1D1D1F] font-medium ring-1 ring-slate-200 shadow-none"
                      : "text-gray-700 hover:bg-gray-200/60"
                  }`}
                >
                  <div className="flex items-center space-x-2.5">
                    <ChannelIcon id={p.id} />
                    <span>{p.label}</span>
                  </div>
                  {p.badge && (
                    <span
                      className={`text-xs px-1.5 py-0.2 rounded-full font-medium ${
                        isSelected
                          ? "bg-white text-[#1D1D1F]"
                          : "bg-[#F5F5F7] text-[#1D1D1F]"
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
                <div className="border-b border-slate-100 pb-3">
                  <div className="flex items-center space-x-2">
                    <ChannelIcon id="ZALO" tileClassName="w-7 h-7 rounded-lg" zaloTextClassName="text-[9px]" />
                    <h3 className="text-base font-medium text-[#1D1D1F]">
                      KẾT NỐI ZALO CÁ NHÂN
                    </h3>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Quét mã QR bằng ứng dụng Zalo trên điện thoại để đồng bộ tin nhắn về app
                  </p>
                </div>

                <div className="flex flex-col md:flex-row items-center gap-6 py-2">
                  {/* QR Box */}
                  <div className="relative p-3 bg-white border-2 border-dashed border-sky-300 rounded-[18px] shadow-none flex flex-col items-center">
                    <div className="w-44 h-44 bg-white rounded-[18px] p-2.5 flex items-center justify-center relative overflow-hidden border border-slate-200">
                      {zaloPhase === "qr" ? (
                        <img
                          src={`/api/zalo/qr?k=${zaloQrKey}`}
                          alt="Mã QR đăng nhập Zalo"
                          className="w-full h-full object-contain"
                        />
                      ) : zaloPhase === "connected" ? (
                        <div className="flex flex-col items-center justify-center text-center px-3">
                          <CheckCircle2 className="w-8 h-8 text-emerald-600 mb-2" />
                          <span className="text-xs text-gray-700 font-medium">
                            Đã kết nối{zaloName ? ` — ${zaloName}` : ""}
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center text-center px-3">
                          <RefreshCw className="w-6 h-6 text-sky-600 animate-spin mb-2" />
                          <span className="text-xs text-gray-500">
                            {zaloPhase === "offline"
                              ? "Sidecar Zalo chưa chạy"
                              : zaloPhase === "expired"
                                ? "Mã QR đã hết hạn"
                                : zaloPhase === "scanned"
                                  ? `Đã quét — chờ xác nhận trên điện thoại${zaloName ? ` (${zaloName})` : ""}`
                                  : zaloPhase === "error"
                                    ? "Lỗi kết nối Zalo"
                                    : "Đang tạo mã QR..."}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center space-x-1.5 text-xs text-gray-500 font-medium mt-2.5">
                      {zaloPhase === "qr" ? (
                        <>
                          <RefreshCw className="w-3 h-3 text-sky-600 animate-spin" />
                          <span>
                            Hết hạn sau <strong>{qrTimer}s</strong>
                          </span>
                        </>
                      ) : zaloPhase === "scanned" ? (
                        <span>Đã quét — bấm xác nhận trên điện thoại</span>
                      ) : zaloPhase === "connected" ? (
                        <span className="text-emerald-600">Đã kết nối{zaloName ? ` — ${zaloName}` : ""}</span>
                      ) : null}
                    </div>
                  </div>

                  {/* Instruction Steps */}
                  <div className="flex-1 space-y-3 text-xs text-gray-700">
                    <div className="flex items-start space-x-2.5">
                      <span className="w-5 h-5 rounded-full bg-sky-100 text-sky-800 font-medium text-xs flex items-center justify-center shrink-0">
                        1
                      </span>
                      <span>Mở ứng dụng <strong>Zalo</strong> trên điện thoại thông minh của bạn.</span>
                    </div>

                    <div className="flex items-start space-x-2.5">
                      <span className="w-5 h-5 rounded-full bg-sky-100 text-sky-800 font-medium text-xs flex items-center justify-center shrink-0">
                        2
                      </span>
                      <span>
                        Chuyển sang tab <strong>Tin nhắn</strong> hoặc <strong>Khám phá</strong>, chọn biểu tượng <strong>Quét mã QR</strong> ở góc trên bên phải.
                      </span>
                    </div>

                    <div className="flex items-start space-x-2.5">
                      <span className="w-5 h-5 rounded-full bg-sky-100 text-sky-800 font-medium text-xs flex items-center justify-center shrink-0">
                        3
                      </span>
                      <span>
                        Hướng camera về mã QR trên màn hình, rồi bấm xác nhận đăng nhập trên điện thoại.
                      </span>
                    </div>

                    <div className="pt-2 space-y-2">
                      {zaloPhase === "offline" || zaloPhase === "error" ? (
                        <button
                          onClick={() => {
                            setZaloError("");
                            startZaloLogin();
                          }}
                          className="w-full h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white font-medium text-[13px] rounded-full shadow-none flex items-center justify-center space-x-1.5 transition-all cursor-pointer"
                        >
                          <Smartphone className="w-4 h-4" />
                          <span>Thử kết nối lại</span>
                        </button>
                      ) : zaloPhase === "expired" ? (
                        <button
                          onClick={() => startZaloLogin()}
                          className="w-full h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white font-medium text-[13px] rounded-full shadow-none flex items-center justify-center space-x-1.5 transition-all cursor-pointer"
                        >
                          <RefreshCw className="w-4 h-4" />
                          <span>Tạo mã QR mới</span>
                        </button>
                      ) : (
                        <button
                          disabled
                          className="w-full h-9 px-4 bg-[#F5F5F7] text-[#6E6E73] font-medium text-[13px] rounded-full flex items-center justify-center space-x-1.5"
                        >
                          <Smartphone className="w-4 h-4" />
                          <span>
                            {zaloPhase === "scanned"
                              ? "Đã quét — chờ xác nhận trên điện thoại..."
                              : zaloPhase === "connected"
                                ? "Đã kết nối!"
                                : "Đang chờ quét mã QR..."}
                          </span>
                        </button>
                      )}
                      {(zaloPhase === "offline" || zaloPhase === "error") && zaloError && (
                        <p className="text-xs text-red-600">{zaloError}</p>
                      )}
                      <p className="text-[11px] text-gray-400">
                        Lưu ý: trong lúc đã nối, đừng mở Zalo Web (chat.zalo.me) hay Zalo trên máy tính — mở là
                        mất kết nối. Điện thoại dùng bình thường.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* FACEBOOK FANPAGE OAUTH */}
            {selectedPlatform === "FACEBOOK" && (
              <div className="space-y-4">
                <div className="border-b border-slate-100 pb-3">
                  <div className="flex items-center space-x-2">
                    <ChannelIcon id="FACEBOOK" tileClassName="w-7 h-7 rounded-lg" glyphTextClassName="text-sm" />
                    <h3 className="text-base font-medium text-[#1D1D1F]">
                      KẾT NỐI FACEBOOK FANPAGE (OAUTH 2.0)
                    </h3>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Đăng nhập tài khoản Facebook để cấp quyền quản lý tin nhắn và bài viết Fanpage
                  </p>
                </div>

                <div className="bg-[#F5F5F7] border border-[#D2D2D7] rounded-[18px] p-4 space-y-2.5 text-xs text-blue-900">
                  <p className="font-medium flex items-center space-x-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#424245]" />
                    <span>Quyền hạn hệ thống yêu cầu:</span>
                  </p>
                  <ul className="list-disc pl-5 space-y-1 text-gray-700 text-xs">
                    <li>Đọc và trả lời tin nhắn từ khách hàng (pages_messaging)</li>
                    <li>Đọc danh sách Fanpage bạn đang quản trị (pages_show_list)</li>
                    <li>Đăng ký Webhook nhận tin nhắn real-time (pages_manage_metadata)</li>
                  </ul>
                </div>

                <button
                  onClick={() => handleSimulateConnect("Gia Vị Sạch Việt Nam (Official)")}
                  disabled={isConnecting}
                  className="w-full h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white font-medium rounded-full shadow-none flex items-center justify-center space-x-2 transition-all cursor-pointer text-[13px]"
                >
                  <span className="w-5 h-5 rounded-full bg-white text-[#1877F2] font-black text-xs flex items-center justify-center">f</span>
                  <span>{isConnecting ? "Đang kết nối Facebook..." : "Tiếp tục dưới tên Nguyễn Hoàng (Facebook)"}</span>
                </button>
              </div>
            )}

            {/* TIKTOK / SHOPEE / OTHERS */}
            {selectedPlatform !== "ZALO" && selectedPlatform !== "FACEBOOK" && (
              <div className="space-y-4 text-center py-6">
                <div className="flex justify-center mb-2">
                  <ChannelIcon
                    id={selectedPlatform}
                    tileClassName="w-14 h-14 rounded-[16px]"
                    glyphTextClassName="text-3xl"
                    zaloTextClassName="text-lg"
                  />
                </div>
                <h3 className="text-base font-medium text-[#1D1D1F]">
                  Kết nối sàn thương mại điện tử {selectedPlatform}
                </h3>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  Tự động đồng bộ tin nhắn trò chuyện và trạng thái đơn hàng từ sàn về Pancake & Poscake.
                </p>
                <button
                  onClick={() => handleSimulateConnect(`Shop ${selectedPlatform} Chính Hãng`)}
                  className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white font-medium text-[13px] rounded-lg shadow-none"
                >
                  Ủy quyền tài khoản {selectedPlatform}
                </button>
              </div>
            )}

            {/* Footer tips */}
            <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-gray-400">
              <span className="flex items-center space-x-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>Bảo mật chuẩn Meta Business Partner & Zalo OpenAPI</span>
              </span>
              <button onClick={onClose} className="h-9 px-3 rounded-lg bg-white border border-[#D2D2D7] text-[13px] font-medium text-[#424245] hover:bg-white">
                Đóng
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
