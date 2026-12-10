"use client";

import React, { useState } from "react";
import {
  X,
  KeyRound,
  ExternalLink,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Copy,
  Lock,
  Sparkles,
} from "lucide-react";

interface ExchangeTokenModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export function ExchangeTokenModal({ isOpen, onClose, onSuccess }: ExchangeTokenModalProps) {
  const [shortToken, setShortToken] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [appId, setAppId] = useState("1166854845794207");
  const [autoSave, setAutoSave] = useState(true);
  const [targetPageIds, setTargetPageIds] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    success: boolean;
    pages: Array<{
      pageId: string;
      pageName: string;
      pageAvatar: string;
      // Bao mat (audit 03/12): token chi co khi autoSave TAT (anh can copy
      // tay); khi autoSave BAT (mac dinh) route khong tra token ve nua vi
      // token da luu server-side — nut Copy chi hien khi co token.
      permanentToken?: string;
      saved?: boolean;
      expiresAt: string;
    }>;
    message: string;
    ads?: {
      saved: boolean;
      hasAdsRead: boolean;
      accounts: Array<{ id: string; name: string }>;
      warning?: string;
    } | null;
    warnings?: string[];
  } | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleExchange = async () => {
    if (!shortToken.trim()) {
      setErrorMsg("Vui lòng dán mã Token ngắn hạn từ Graph API Explorer");
      return;
    }
    if (!appSecret.trim()) {
      setErrorMsg("Vui lòng nhập App Secret (Khóa bí mật của App trên Meta)");
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    setResult(null);

    try {
      const res = await fetch("/api/facebook/exchange-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shortLivedToken: shortToken.trim(),
          appSecret: appSecret.trim(),
          appId: appId.trim(),
          autoSave,
          selectedPageIds: targetPageIds
            .split(",")
            .map((id) => id.trim())
            .filter(Boolean),
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setResult(data);
        setShortToken("");
        setAppSecret("");
        if (onSuccess) onSuccess();
      } else {
        setErrorMsg(data.error || "Không thể đổi Token. Vui lòng kiểm tra lại App Secret và Token.");
      }
    } catch (e: any) {
      setErrorMsg(e.message || "Lỗi kết nối máy chủ");
    } finally {
      setIsLoading(false);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white rounded-[18px] shadow-none-2xl max-w-xl w-full overflow-hidden border border-[#D2D2D7] flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-[#F5F5F7]/70">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0071E3] text-white flex items-center justify-center font-medium shadow-none">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-medium text-[#1D1D1F]">
                Đổi Token Sang Vĩnh Viễn (Never Expire)
              </h2>
              <p className="text-xs text-[#6E6E73]">
                Tự động chuyển User Token 1-2h thành Page Token không bao giờ hết hạn
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            title="Đóng"
            className="w-9 h-9 flex items-center justify-center text-[#86868B] hover:text-[#424245] hover:bg-[#F5F5F7] rounded-full cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1 text-[13px]">
          {/* Quick Explanation */}
          <div className="p-3 bg-[#F5F5F7]/70 border border-[#D2D2D7]/80 rounded-[18px] space-y-1.5 text-blue-900">
            <div className="flex items-center space-x-1.5 font-medium text-xs">
              <Sparkles className="w-3.5 h-3.5 text-[#424245] shrink-0" />
              <span>Tại sao cần bước này?</span>
            </div>
            <p className="text-xs leading-relaxed text-blue-800">
              Token tạo từ <strong>Graph API Explorer</strong> mặc định chỉ sống được <strong>1 - 2 tiếng</strong>.
              Công cụ này dùng cơ chế chính thống của Meta: kết hợp với <strong>App Secret</strong> để đổi thành Page Access Token <strong>vĩnh viễn (Never Expire)</strong> mà không lo bị ngắt kết nối.
            </p>
          </div>

          {/* Form */}
          {!result && (
            <div className="space-y-3.5">
              {/* App ID Input */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#6E6E73]">
                  0. ID ứng dụng (App ID)
                </label>
                <input
                  type="text"
                  value={appId}
                  onChange={(e) => setAppId(e.target.value)}
                  placeholder="VD: 1166854845794207"
                  className="w-full h-10 px-3 border border-[#D2D2D7] rounded-lg font-mono text-[13px] focus:outline-hidden focus:border-slate-400 bg-white focus:bg-white"
                />
                <p className="text-xs text-[#86868B]">
                  Token đổi ra sẽ thuộc về app này — kiểm tra đúng ID app Omni CRM trước khi đổi.
                </p>
              </div>

              {/* App Secret Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-[#6E6E73] flex items-center space-x-1">
                    <Lock className="w-3.5 h-3.5 text-[#6E6E73]" />
                    <span>1. Khóa bí mật ứng dụng (App Secret)</span>
                  </label>
                  <a
                    href="https://developers.facebook.com/apps/1166854845794207/settings/basic/"
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-[#424245] hover:underline flex items-center space-x-0.5"
                  >
                    <span>Lấy trong Meta Dashboard</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <input
                  type="password"
                  value={appSecret}
                  onChange={(e) => setAppSecret(e.target.value)}
                  placeholder="Nhập App Secret (Ví dụ: a1b2c3d4e5f6...)"
                  className="w-full h-10 px-3 border border-[#D2D2D7] rounded-lg font-mono text-[13px] focus:outline-hidden focus:border-slate-400 bg-white focus:bg-white"
                />
                <p className="text-xs text-[#86868B]">
                  Vào: <em>developers.facebook.com → Ứng dụng Omni CRM → Cài đặt ứng dụng → Cơ bản → Dòng &quot;Khóa bí mật của ứng dụng&quot; (Bấm Hiển thị)</em>.
                </p>
              </div>

              {/* Short Token Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-[#6E6E73]">
                    2. Token ngắn hạn từ Graph API Explorer
                  </label>
                  <a
                    href="https://developers.facebook.com/tools/explorer/"
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-[#424245] hover:underline flex items-center space-x-0.5"
                  >
                    <span>Mở Graph API Explorer</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <textarea
                  rows={3}
                  value={shortToken}
                  onChange={(e) => setShortToken(e.target.value)}
                  placeholder="Dán User Token ngắn hạn vừa tạo tại Graph API Explorer..."
                  className="w-full p-2.5 border border-[#D2D2D7] rounded-lg font-mono text-[13px] focus:outline-hidden focus:border-slate-400 bg-white focus:bg-white resize-none"
                />
                <p className="text-xs text-[#86868B]">
                  Bình luận quảng cáo lấy bằng Page token và webhook feed, kể cả
                  quảng cáo do tài khoản khác chạy. Quyền ads_read không bắt buộc.
                </p>
              </div>

              {/* Options */}
              <div className="flex items-center space-x-2 pt-1">
                <input
                  type="checkbox"
                  id="autoSaveCheckbox"
                  checked={autoSave}
                  onChange={(e) => setAutoSave(e.target.checked)}
                  className="rounded border-zinc-300 text-[#424245] focus:ring-blue-500 cursor-pointer"
                />
                <label htmlFor="autoSaveCheckbox" className="text-[#424245] cursor-pointer select-none">
                  Tự động lưu Token vĩnh viễn của Trang đích vào hệ thống CRM
                </label>
              </div>
              {autoSave && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#6E6E73]">
                    ID Fanpage đích (không bắt buộc)
                  </label>
                  <input
                    type="text"
                    value={targetPageIds}
                    onChange={(e) => setTargetPageIds(e.target.value)}
                    placeholder="Nhập ID Fanpage cần lưu"
                    className="w-full h-10 px-3 border border-[#D2D2D7] rounded-lg font-mono text-[13px] focus:outline-hidden focus:border-slate-400 bg-white focus:bg-white"
                  />
                  <p className="text-xs text-[#86868B]">
                    Để trống: chỉ cập nhật Trang đã kết nối trong CRM, không tự
                    kích hoạt mọi Trang token chạm tới. Muốn lưu Trang mới,
                    nhập ID của đúng Trang đó (nhiều Trang cách nhau dấu phẩy).
                  </p>
                </div>
              )}

              {errorMsg && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>
          )}

          {/* Success Result */}
          {result && (
            <div className="space-y-3 animate-in fade-in">
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-[18px] text-emerald-800 flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="font-medium">{result.message}</span>
              </div>

              {result.ads?.saved && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-[18px] text-emerald-800 text-xs">
                  Đã lưu thêm cấu hình quảng cáo với {result.ads.accounts.length}{" "}
                  tài khoản quảng cáo
                  {result.ads.accounts.length
                    ? `: ${result.ads.accounts.map((a) => a.name || a.id).join(", ")}`
                    : ""}
                  . Bấm Đồng bộ ở Hộp thư để lấy bình luận quảng cáo.
                </div>
              )}
              {(result.warnings || []).map((w, i) => (
                <div
                  key={i}
                  className="p-3 bg-amber-50 border border-amber-200 rounded-[18px] text-amber-800 text-xs flex items-start space-x-2"
                >
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}

              <div className="space-y-2">
                <div className="font-medium text-[#1D1D1F] text-xs">
                  Danh sách {result.pages.length} Fanpage đã sở hữu Token Vĩnh Viễn:
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {result.pages.map((p) => (
                    <div
                      key={p.pageId}
                      className="p-3 bg-[#F5F5F7] border border-[#D2D2D7] rounded-[18px] flex items-center justify-between"
                    >
                      <div className="flex items-center space-x-2.5 overflow-hidden">
                        {p.pageAvatar ? (
                          <img
                            src={p.pageAvatar}
                            alt={p.pageName}
                            className="w-8 h-8 rounded-full object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-[#0071E3] text-white font-medium flex items-center justify-center shrink-0">
                            {p.pageName.charAt(0)}
                          </div>
                        )}
                        <div className="truncate">
                          <div className="font-medium text-[#1D1D1F] truncate">{p.pageName}</div>
                          <div className="text-xs text-[#6E6E73] font-mono">ID: {p.pageId}</div>
                        </div>
                      </div>

                      <div className="flex items-center space-x-2 shrink-0">
                        <span className="flex items-center gap-1.5 font-medium text-emerald-700 whitespace-nowrap text-xs">
                          <span className="w-2 h-2 rounded-full bg-emerald-500" />
                          <span>{p.saved ? "Đã lưu vào CRM" : "Chưa lưu"}</span>
                        </span>
                        {p.permanentToken && (
                          <button
                            onClick={() => copyToClipboard(p.permanentToken as string, p.pageId)}
                            className="h-9 px-3.5 bg-white border border-[#D2D2D7] hover:bg-white text-[#424245] rounded-full text-[13px] font-medium flex items-center space-x-1 cursor-pointer transition-all"
                          >
                            <Copy className="w-4 h-4" />
                            <span>{copiedId === p.pageId ? "Đã copy!" : "Copy"}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 bg-[#F5F5F7]/70 flex items-center justify-between">
          <div className="text-xs text-[#6E6E73]">
            {result ? "Đã đồng bộ vào CRM thành công" : "Bảo mật: App Secret không lưu trên máy chủ"}
          </div>
          <div className="flex items-center space-x-2">
            <button
              onClick={onClose}
              className="h-9 px-4 bg-white border border-[#D2D2D7] text-[13px] text-[#424245] hover:bg-white rounded-full font-medium cursor-pointer transition-colors"
            >
              {result ? "Đóng" : "Hủy"}
            </button>
            {!result && (
              <button
                onClick={handleExchange}
                disabled={isLoading || !shortToken.trim() || !appSecret.trim()}
                className={`h-9 px-4 text-[13px] font-medium rounded-lg flex items-center space-x-1.5 shadow-none transition-all cursor-pointer ${
                  !isLoading && shortToken.trim() && appSecret.trim()
                    ? "bg-[#0071E3] hover:bg-[#0077ED] text-white active:scale-[0.98]"
                    : "bg-zinc-200 text-[#86868B] cursor-not-allowed"
                }`}
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
                <span>{isLoading ? "Đang xử lý..." : "Đổi sang Token Vĩnh Viễn"}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
