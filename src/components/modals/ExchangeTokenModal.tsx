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
  const [appId, setAppId] = useState("1464713635679184");
  const [autoSave, setAutoSave] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    success: boolean;
    pages: Array<{
      pageId: string;
      pageName: string;
      pageAvatar: string;
      permanentToken: string;
      expiresAt: string;
    }>;
    message: string;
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
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setResult(data);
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
      <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full overflow-hidden border border-zinc-200 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-4 border-b border-zinc-100 flex items-center justify-between bg-zinc-50/70">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold shadow-xs">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-900">
                Đổi Token Sang Vĩnh Viễn (Never Expire)
              </h2>
              <p className="text-xs text-zinc-500">
                Tự động chuyển User Token 1-2h thành Page Token không bao giờ hết hạn
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 rounded-lg cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
          {/* Quick Explanation */}
          <div className="p-3 bg-blue-50/70 border border-blue-200/80 rounded-xl space-y-1.5 text-blue-900">
            <div className="flex items-center space-x-1.5 font-semibold text-xs">
              <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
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
              {/* App Secret Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-zinc-800 flex items-center space-x-1">
                    <Lock className="w-3.5 h-3.5 text-zinc-500" />
                    <span>1. Khóa bí mật ứng dụng (App Secret)</span>
                  </label>
                  <a
                    href="https://developers.facebook.com/apps/1464713635679184/settings/basic/"
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-blue-600 hover:underline flex items-center space-x-0.5"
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
                  className="w-full px-3 py-2 border border-zinc-200 rounded-lg font-mono text-xs focus:outline-hidden focus:border-zinc-400 bg-zinc-50 focus:bg-white"
                />
                <p className="text-[11px] text-zinc-400">
                  Vào: <em>developers.facebook.com → Ứng dụng MTCRM → Cài đặt ứng dụng → Cơ bản → Dòng &quot;Khóa bí mật của ứng dụng&quot; (Bấm Hiển thị)</em>.
                </p>
              </div>

              {/* Short Token Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-zinc-800">
                    2. Token ngắn hạn từ Graph API Explorer
                  </label>
                  <a
                    href="https://developers.facebook.com/tools/explorer/"
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-blue-600 hover:underline flex items-center space-x-0.5"
                  >
                    <span>Mở Graph API Explorer</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <textarea
                  rows={3}
                  value={shortToken}
                  onChange={(e) => setShortToken(e.target.value)}
                  placeholder="Dán User Token hoặc Page Token ngắn hạn vừa tạo tại Graph API Explorer..."
                  className="w-full p-2.5 border border-zinc-200 rounded-lg font-mono text-xs focus:outline-hidden focus:border-zinc-400 bg-zinc-50 focus:bg-white resize-none"
                />
              </div>

              {/* Options */}
              <div className="flex items-center space-x-2 pt-1">
                <input
                  type="checkbox"
                  id="autoSaveCheckbox"
                  checked={autoSave}
                  onChange={(e) => setAutoSave(e.target.checked)}
                  className="rounded border-zinc-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
                <label htmlFor="autoSaveCheckbox" className="text-zinc-700 cursor-pointer select-none">
                  Tự động lưu Token vĩnh viễn của các Fanpage vào hệ thống CRM
                </label>
              </div>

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
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="font-semibold">{result.message}</span>
              </div>

              <div className="space-y-2">
                <div className="font-semibold text-zinc-800 text-xs">
                  Danh sách {result.pages.length} Fanpage đã sở hữu Token Vĩnh Viễn:
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {result.pages.map((p) => (
                    <div
                      key={p.pageId}
                      className="p-3 bg-zinc-50 border border-zinc-200 rounded-xl flex items-center justify-between"
                    >
                      <div className="flex items-center space-x-2.5 overflow-hidden">
                        {p.pageAvatar ? (
                          <img
                            src={p.pageAvatar}
                            alt={p.pageName}
                            className="w-8 h-8 rounded-full object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center shrink-0">
                            {p.pageName.charAt(0)}
                          </div>
                        )}
                        <div className="truncate">
                          <div className="font-semibold text-zinc-900 truncate">{p.pageName}</div>
                          <div className="text-[11px] text-zinc-500 font-mono">ID: {p.pageId}</div>
                        </div>
                      </div>

                      <div className="flex items-center space-x-2 shrink-0">
                        <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded-md text-[11px] font-semibold border border-emerald-200">
                          ✓ Vĩnh viễn
                        </span>
                        <button
                          onClick={() => copyToClipboard(p.permanentToken, p.pageId)}
                          className="px-2 py-1 bg-white border border-zinc-200 hover:bg-zinc-100 text-zinc-700 rounded-md text-[11px] font-medium flex items-center space-x-1 cursor-pointer transition-all"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{copiedId === p.pageId ? "Đã copy!" : "Copy"}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-zinc-100 bg-zinc-50/70 flex items-center justify-between">
          <div className="text-[11px] text-zinc-500">
            {result ? "Đã đồng bộ vào CRM thành công" : "Bảo mật: App Secret không lưu trên máy chủ"}
          </div>
          <div className="flex items-center space-x-2">
            <button
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs text-zinc-600 hover:bg-zinc-200/60 rounded-lg font-medium cursor-pointer transition-colors"
            >
              {result ? "Đóng" : "Hủy"}
            </button>
            {!result && (
              <button
                onClick={handleExchange}
                disabled={isLoading || !shortToken.trim() || !appSecret.trim()}
                className={`px-4 py-1.5 text-xs font-semibold rounded-lg flex items-center space-x-1.5 shadow-xs transition-all cursor-pointer ${
                  !isLoading && shortToken.trim() && appSecret.trim()
                    ? "bg-zinc-900 hover:bg-zinc-800 text-white active:scale-[0.98]"
                    : "bg-zinc-200 text-zinc-400 cursor-not-allowed"
                }`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
                <span>{isLoading ? "Đang xử lý..." : "Đổi sang Token Vĩnh Viễn"}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
