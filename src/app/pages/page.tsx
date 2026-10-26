"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Layers,
  Facebook,
  CheckCircle2,
  Plus,
  RefreshCw,
  ExternalLink,
  MessageSquare,
  ShieldCheck,
  ChevronRight,
  Filter,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { ConnectChannelModal } from "@/components/modals/ConnectChannelModal";

export default function PagesManagementPage() {
  const router = useRouter();
  const { channels, selectedChannelId, setSelectedChannelId } = useCrmStore();
  const [selectedPageIds, setSelectedPageIds] = useState<string[]>(["ch-fb-1", "ch-fb-2"]);
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);

  const toggleSelectPage = (id: string) => {
    setSelectedPageIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleEnterSinglePage = (pageId: string) => {
    setSelectedChannelId(pageId);
    router.push("/conversations");
  };

  const handleConsolidatePages = () => {
    setSelectedChannelId("ALL");
    router.push("/conversations");
  };

  return (
    <div className="min-h-[calc(100vh-56px)] bg-[#f8fafc] p-6 space-y-6">
      {/* Top Banner & Actions (Tương tự ảnh Cột 2, Ảnh 1) */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-gray-900 tracking-tight flex items-center space-x-2">
            <Layers className="w-5 h-5 text-blue-600" />
            <span>Chọn Trang & Chế Độ Gộp Trang (Pancake Pages)</span>
          </h1>
          <p className="text-xs text-gray-500">
            Quản lý các Fanpage Facebook và Zalo OA đang kết nối. Chọn một trang hoặc gộp nhiều trang để trực chat.
          </p>
        </div>

        <div className="flex items-center space-x-2.5">
          {/* Nút Gộp trang nổi bật */}
          <button
            onClick={handleConsolidatePages}
            className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-extrabold text-xs rounded-xl shadow-md flex items-center space-x-2 transition-all cursor-pointer"
          >
            <Layers className="w-4 h-4" />
            <span>Gộp {selectedPageIds.length} trang đã chọn vào 1 màn hình</span>
          </button>

          <button
            onClick={() => setIsConnectModalOpen(true)}
            className="px-3.5 py-2 bg-white border border-gray-200 text-gray-800 font-bold text-xs rounded-xl hover:bg-gray-50 flex items-center space-x-1.5 shadow-2xs"
          >
            <Plus className="w-4 h-4 text-blue-600" />
            <span>+ Kết nối thêm Kênh</span>
          </button>
        </div>
      </div>

      {/* Quick Filter & Search */}
      <div className="flex items-center justify-between text-xs text-gray-500 bg-white p-3 rounded-xl border border-gray-200 shadow-2xs">
        <div className="flex items-center space-x-4">
          <span className="font-bold text-gray-800">
            Đã chọn {selectedPageIds.length}/{channels.length} trang
          </span>
          <button
            onClick={() =>
              setSelectedPageIds(
                selectedPageIds.length === channels.length ? [] : channels.map((c) => c.id)
              )
            }
            className="text-blue-600 hover:underline font-semibold"
          >
            {selectedPageIds.length === channels.length ? "Bỏ chọn tất cả" : "Chọn tất cả"}
          </button>
        </div>

        <div className="flex items-center space-x-2">
          <span className="text-[11px] text-gray-400">Trạng thái Webhook:</span>
          <span className="inline-flex items-center space-x-1 text-emerald-600 font-bold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 text-[10px]">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>Tất cả đang đồng bộ</span>
          </span>
        </div>
      </div>

      {/* Pages Card Grid (Mô phỏng chính xác Cột 2, Ảnh 1 của Pancake) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {channels.map((ch) => {
          const isChecked = selectedPageIds.includes(ch.id);

          return (
            <div
              key={ch.id}
              onClick={() => toggleSelectPage(ch.id)}
              className={`bg-white rounded-2xl border-2 p-5 flex flex-col justify-between transition-all cursor-pointer relative shadow-2xs hover:shadow-md ${
                isChecked
                  ? "border-blue-600 ring-4 ring-blue-500/10"
                  : "border-gray-200 hover:border-gray-300"
              }`}
            >
              {/* Checkbox Top Right */}
              <div className="absolute top-4 right-4">
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggleSelectPage(ch.id)}
                  className="w-4 h-4 text-blue-600 rounded cursor-pointer"
                />
              </div>

              {/* Page Identity */}
              <div className="flex items-start space-x-3.5 pr-6">
                <div className="relative shrink-0">
                  <img
                    src={ch.avatar}
                    alt={ch.name}
                    className="w-14 h-14 rounded-2xl object-cover ring-2 ring-gray-100 shadow-sm"
                  />
                  <span
                    className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full flex items-center justify-center text-[10px] text-white font-bold ring-2 ring-white ${
                      ch.platform === "FACEBOOK" ? "bg-blue-600" : "bg-sky-500"
                    }`}
                  >
                    {ch.platform === "FACEBOOK" ? "f" : "Z"}
                  </span>
                </div>

                <div className="flex-1 min-w-0">
                  <h3 className="font-extrabold text-sm text-gray-900 truncate leading-snug">
                    {ch.name}
                  </h3>
                  <p className="text-[11px] text-gray-400 mt-0.5 truncate">
                    ID: {ch.externalId}
                  </p>
                  <div className="flex items-center space-x-1.5 mt-1.5">
                    <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-gray-100 text-gray-700">
                      Quản trị viên
                    </span>
                    <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Đang kết nối
                    </span>
                  </div>
                </div>
              </div>

              {/* Metrics Divider */}
              <div className="my-4 pt-3 border-t border-gray-100 grid grid-cols-2 gap-2 text-xs">
                <div className="bg-gray-50 p-2 rounded-xl border border-gray-100">
                  <span className="text-[10px] text-gray-400 block font-medium">Chưa đọc</span>
                  <span className="text-sm font-extrabold text-rose-600">
                    {ch.unreadCount} tin nhắn
                  </span>
                </div>
                <div className="bg-gray-50 p-2 rounded-xl border border-gray-100">
                  <span className="text-[10px] text-gray-400 block font-medium">Kho mặc định</span>
                  <span className="text-xs font-bold text-gray-800 truncate block">
                    Kho gia vị 1
                  </span>
                </div>
              </div>

              {/* Action Button: Vào trang */}
              <div className="flex items-center space-x-2 pt-1">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleEnterSinglePage(ch.id);
                  }}
                  className="flex-1 py-2 rounded-xl bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white font-extrabold text-xs transition-all flex items-center justify-center space-x-1"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Vào trang này</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal Connect Channel */}
      <ConnectChannelModal
        isOpen={isConnectModalOpen}
        onClose={() => setIsConnectModalOpen(false)}
      />
    </div>
  );
}
