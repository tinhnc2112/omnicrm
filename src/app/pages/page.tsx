"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Sparkles,
  Eye,
  EyeOff,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ExternalLink,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";
import { ExchangeTokenModal } from "@/components/modals/ExchangeTokenModal";

export default function PagesManagementPage() {
  const router = useRouter();
  const { channels, warehouses, selectedChannelId, setSelectedChannelId, updateChannelConfig, toggleCombinedPages, facebookConnectedPage, fetchChannels } = useCrmStore(
    useShallow((s) => ({ channels: s.channels, warehouses: s.warehouses, selectedChannelId: s.selectedChannelId, setSelectedChannelId: s.setSelectedChannelId, updateChannelConfig: s.updateChannelConfig, toggleCombinedPages: s.toggleCombinedPages, facebookConnectedPage: s.facebookConnectedPage, fetchChannels: s.fetchChannels }))
  );

  const [selectedIds, setSelectedIds] = useState<string[]>(channels.map((c) => c.id));

  // Kết nối Fanpage mới (mở bằng hộp thoại; bảng gộp phía trên đã là danh sách trang)
  const [showAddPageForm, setShowAddPageForm] = useState(false);
  const [fbPageToken, setFbPageToken] = useState("");
  const [isTestingFb, setIsTestingFb] = useState(false);
  const [fbConnectSuccess, setFbConnectSuccess] = useState<{
    id: string;
    name: string;
    avatar: string;
    webhookSubscribed?: boolean;
    subscribeNotice?: string;
  } | null>(null);
  const [fbError, setFbError] = useState<string | null>(null);
  const [showNewPageToken, setShowNewPageToken] = useState(false);
  const [isExchangeModalOpen, setIsExchangeModalOpen] = useState(false);

  const closeConnectForm = () => {
    setShowAddPageForm(false);
    setFbPageToken("");
    setFbError(null);
    setFbConnectSuccess(null);
  };

  const openConnectForm = () => {
    setShowAddPageForm(true);
  };

  const handleTestMetaDirect = async () => {
    if (!fbPageToken.trim()) {
      setFbError("Vui lòng dán Page Access Token của bạn vào ô bên dưới!");
      return;
    }
    setIsTestingFb(true);
    setFbError(null);
    setFbConnectSuccess(null);
    try {
      const res = await fetch("/api/facebook/test-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pageAccessToken: fbPageToken.trim() }),
      });
      const data = await res.json();
      if (data.success && data.page) {
        setFbConnectSuccess({
          ...data.page,
          webhookSubscribed: data.webhookSubscribed,
          subscribeNotice: data.subscribeNotice,
        });
        setFbPageToken("");
        setShowAddPageForm(false);
        setShowNewPageToken(false);
        fetchChannels();
      } else {
        setFbError(data.error || "Token không hợp lệ hoặc không có quyền truy cập Fanpage.");
      }
    } catch (e: any) {
      setFbError("Không thể kết nối đến máy chủ. Hãy thử lại!");
    } finally {
      setIsTestingFb(false);
    }
  };

  const togglePageSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleEnterCombined = async () => {
    await toggleCombinedPages(selectedIds);
    setSelectedChannelId("ALL");
    router.push("/conversations");
  };

  const handleEnterSingle = (channelId: string) => {
    setSelectedChannelId(channelId);
    router.push("/conversations");
  };

  return (
    <>
    <div className="min-h-[calc(100vh-56px)] bg-white p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-[17px] font-medium tracking-tight text-[#1D1D1F]">
            Quản lý Trang & Gộp Trang
          </h1>
          <p className="text-[13px] text-[#6E6E73] mt-1">
            Cấu hình kho mặc định cho từng Fanpage và gộp nhiều trang vào một hộp thư chung
          </p>
        </div>

        <div className="flex items-center space-x-2.5">
          <button
            onClick={handleEnterCombined}
            className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full text-[13px] font-medium cursor-pointer transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] shadow-none"
          >
            Trực chat gộp ({selectedIds.length} trang)
          </button>
          <button
            onClick={() => setIsExchangeModalOpen(true)}
            className="h-9 px-4 bg-[#F5F5F7] hover:bg-[#E8E8ED] active:scale-[0.98] text-[#424245] rounded-full text-[13px] font-medium flex items-center space-x-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#424245]" />
            <span>Đổi Token Vĩnh Viễn</span>
          </button>
          <button
            onClick={openConnectForm}
            className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full text-[13px] font-medium flex items-center space-x-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Kết nối Fanpage mới</span>
          </button>
        </div>
      </div>

      {/* Pages List Card */}
      <div className="bg-[#F5F5F7] rounded-[18px] shadow-none overflow-hidden">
        <div className="p-4 border-b border-[#D2D2D7]/80 flex items-center justify-between text-xs text-[#6E6E73]">
          <span className="font-medium text-[#424245]">
            Đã chọn {selectedIds.length}/{channels.length} trang để gộp hộp thư
          </span>
          <button
            onClick={() =>
              setSelectedIds(selectedIds.length === channels.length ? [] : channels.map((c) => c.id))
            }
            className="text-[#424245] hover:text-[#1D1D1F] font-medium cursor-pointer active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          >
            {selectedIds.length === channels.length ? "Bỏ chọn tất cả" : "Chọn tất cả"}
          </button>
        </div>

        {channels.length === 0 ? (
          <div className="p-12 text-center text-xs text-[#86868B] space-y-2">
            <p className="font-medium text-[#424245]">Chưa có Fanpage nào được kết nối</p>
            <p className="text-xs text-[#86868B]">
              Bấm nút bên dưới để nhập Page Access Token và kết nối Fanpage ngay tại đây.
            </p>
            <button
              onClick={openConnectForm}
              className="mt-3 inline-flex items-center h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full text-[13px] font-medium transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
            >
              Kết nối Fanpage ngay
            </button>
          </div>
        ) : (
          <table className="w-full text-left text-[13px]">
            <thead className="bg-[#F5F5F7]/80 border-b border-[#D2D2D7] text-xs uppercase tracking-wide text-[#6E6E73] font-medium">
              <tr>
                <th className="py-3 px-4 w-12 text-center whitespace-nowrap">Gộp</th>
                <th className="py-3 px-4 whitespace-nowrap">Tên Fanpage</th>
                <th className="py-3 px-4 whitespace-nowrap">Nền tảng</th>
                <th className="py-3 px-4 whitespace-nowrap">Page ID</th>
                <th className="py-3 px-4 whitespace-nowrap">Kho xuất hàng mặc định</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8E8ED]">
              {channels.map((ch) => {
                const isChecked = selectedIds.includes(ch.id);
                return (
                  <tr key={ch.id} className="hover:bg-[#F5F5F7]/60 transition-colors">
                    <td className="py-3 px-4 text-center">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => togglePageSelect(ch.id)}
                        className="rounded border-zinc-300 text-[#424245] focus:ring-blue-500 cursor-pointer w-4 h-4"
                      />
                    </td>
                    <td className="py-3 px-4 font-medium text-[#1D1D1F]">
                      <div className="flex items-center space-x-2.5">
                        {ch.avatar ? (
                          <img
                            src={ch.avatar}
                            alt={ch.name}
                            className="w-7 h-7 rounded-full object-cover shrink-0 bg-[#F5F5F7]"
                          />
                        ) : (
                          <div className="w-7 h-7 rounded-full bg-[#F5F5F7] text-[#424245] text-xs font-medium flex items-center justify-center shrink-0">
                            {ch.name.charAt(0)}
                          </div>
                        )}
                        <span className="truncate" title={ch.name}>{ch.name}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-[#515154] font-medium whitespace-nowrap">{ch.platform}</td>
                    <td className="py-3 px-4 text-[#515154] font-mono text-xs tabular-nums whitespace-nowrap">
                      {ch.externalId}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <select
                        value={ch.defaultWarehouseId || ""}
                        onChange={(e) => updateChannelConfig(ch.id, e.target.value)}
                        className="p-1.5 border border-[#D2D2D7] rounded-lg text-xs bg-white text-[#1D1D1F] outline-hidden font-medium"
                      >
                        <option value="">(Chọn kho mặc định)</option>
                        {warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => handleEnterSingle(ch.id)}
                        className="h-9 px-3.5 text-[13px] border border-[#D2D2D7] rounded-full text-[#424245] bg-white hover:bg-white active:scale-[0.98] cursor-pointer font-medium transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                      >
                        Vào chat riêng
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
      {showAddPageForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/30" onClick={closeConnectForm} />
          <div className="relative bg-white rounded-[20px] shadow-xl w-full max-w-lg p-6 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-medium text-[15px] text-[#1D1D1F]">Kết nối Fanpage mới</h3>
                <p className="text-xs text-[#6E6E73] mt-0.5">
                  Nhập Page Access Token, hệ thống kiểm tra với Meta Graph API và mã hóa sau khi lưu
                </p>
              </div>
              <button
                onClick={closeConnectForm}
                className="w-8 h-8 flex items-center justify-center rounded-full bg-[#F5F5F7] text-[#6E6E73] hover:text-[#1D1D1F] cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>
            <a
              href="https://developers.facebook.com/tools/explorer/"
              target="_blank"
              rel="noreferrer"
              className="text-xs text-[#424245] hover:underline flex items-center space-x-1 font-medium"
            >
              <span>Mở Graph API Explorer</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <div className="relative">
              <textarea
                rows={2}
                value={fbPageToken}
                onChange={(e) => setFbPageToken(e.target.value)}
                placeholder="Dán mã Page Access Token (bắt đầu bằng EAAU... hoặc EAAK...) tại đây..."
                className={`w-full p-2.5 pr-8 border border-[#D2D2D7] rounded-[12px] text-xs font-mono bg-[#F5F5F7] focus:bg-white outline-hidden focus:border-[#0071E3] ${
                  !showNewPageToken && fbPageToken ? "blur-[3px] select-none hover:blur-none transition-all" : ""
                }`}
              />
              <button
                type="button"
                onClick={() => setShowNewPageToken(!showNewPageToken)}
                className="absolute right-2.5 top-2.5 text-[#86868B] hover:text-[#424245]"
                title={showNewPageToken ? "Ẩn mã Token" : "Hiện rõ Token"}
              >
                {showNewPageToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            {fbError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-[12px] text-xs font-medium flex items-center space-x-1.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{fbError}</span>
              </div>
            )}
            {fbConnectSuccess && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-[12px] text-xs text-emerald-800 flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Đã kết nối thành công: {fbConnectSuccess.name} (ID: {fbConnectSuccess.id})
                </span>
              </div>
            )}
            <div className="flex items-center justify-end space-x-2 pt-1">
              <button
                onClick={closeConnectForm}
                className="px-3 py-2 text-xs text-[#515154] hover:bg-[#F5F5F7] rounded-full font-medium cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                onClick={handleTestMetaDirect}
                disabled={isTestingFb || !fbPageToken.trim()}
                className={`h-9 px-4 font-medium text-[13px] rounded-full flex items-center space-x-1.5 transition-all cursor-pointer active:scale-[0.98] ${
                  fbPageToken.trim() && !isTestingFb
                    ? "bg-[#0071E3] hover:bg-[#0077ED] text-white"
                    : "bg-[#F5F5F7] text-[#86868B] cursor-not-allowed"
                }`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isTestingFb ? "animate-spin" : ""}`} />
                <span>{isTestingFb ? "Đang xác thực với Meta..." : "Kiểm tra Token & Kết Nối Page"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      <ExchangeTokenModal
        isOpen={isExchangeModalOpen}
        onClose={() => setIsExchangeModalOpen(false)}
        onSuccess={() => fetchChannels()}
      />
    </>
  );
}
