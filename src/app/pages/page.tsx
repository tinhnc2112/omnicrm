"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Plus } from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";

export default function PagesManagementPage() {
  const router = useRouter();
  const {
    channels,
    warehouses,
    selectedChannelId,
    setSelectedChannelId,
    updateChannelConfig,
    toggleCombinedPages,
    facebookConnectedPage,
  } = useCrmStore();

  const [selectedIds, setSelectedIds] = useState<string[]>(channels.map((c) => c.id));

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
    <div className="min-h-[calc(100vh-56px)] bg-zinc-50/50 p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight bg-linear-to-r from-zinc-950 to-zinc-600 bg-clip-text text-transparent text-balance">
            Quản lý Trang & Gộp Trang
          </h1>
          <p className="text-xs text-zinc-500 mt-1">
            Cấu hình kho mặc định cho từng Fanpage và gộp nhiều trang vào một hộp thư chung
          </p>
        </div>

        <div className="flex items-center space-x-2.5">
          <button
            onClick={handleEnterCombined}
            className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] text-white rounded-lg text-xs font-semibold cursor-pointer transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] shadow-xs"
          >
            Trực chat gộp ({selectedIds.length} trang)
          </button>
          <Link
            href="/settings"
            className="px-4 py-2 border border-zinc-200 bg-white hover:bg-zinc-50 active:scale-[0.98] text-zinc-700 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Kết nối Fanpage mới</span>
          </Link>
        </div>
      </div>

      {/* Pages List Card */}
      <div className="bg-white rounded-xl border border-zinc-200/80 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-zinc-200/80 flex items-center justify-between text-xs text-zinc-500">
          <span className="font-medium text-zinc-700">
            Đã chọn {selectedIds.length}/{channels.length} trang để gộp hộp thư
          </span>
          <button
            onClick={() =>
              setSelectedIds(selectedIds.length === channels.length ? [] : channels.map((c) => c.id))
            }
            className="text-blue-600 hover:text-blue-700 font-semibold cursor-pointer active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          >
            {selectedIds.length === channels.length ? "Bỏ chọn tất cả" : "Chọn tất cả"}
          </button>
        </div>

        {channels.length === 0 ? (
          <div className="p-12 text-center text-xs text-zinc-400 space-y-2">
            <p className="font-semibold text-zinc-700">Chưa có Fanpage nào được kết nối</p>
            <p className="text-xs text-zinc-400">
              Vui lòng vào mục Cài đặt và nhập Page Access Token để kết nối Fanpage của bạn.
            </p>
            <Link
              href="/settings"
              className="mt-3 inline-block px-4 py-2 bg-zinc-900 active:scale-[0.98] text-white rounded-lg text-xs font-semibold transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            >
              Vào Cài đặt kết nối Fanpage
            </Link>
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50/80 border-b border-zinc-200/80 text-zinc-500 font-medium">
              <tr>
                <th className="py-3 px-4 w-12 text-center">Gộp</th>
                <th className="py-3 px-4">Tên Fanpage</th>
                <th className="py-3 px-4">Nền tảng</th>
                <th className="py-3 px-4">Page ID</th>
                <th className="py-3 px-4">Kho xuất hàng mặc định</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {channels.map((ch) => {
                const isChecked = selectedIds.includes(ch.id);
                return (
                  <tr key={ch.id} className="hover:bg-zinc-50/60 transition-colors">
                    <td className="py-3.5 px-4 text-center">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => togglePageSelect(ch.id)}
                        className="rounded border-zinc-300 text-blue-600 focus:ring-blue-500 cursor-pointer w-4 h-4"
                      />
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-zinc-900">
                      <div className="flex items-center space-x-2.5">
                        {ch.avatar ? (
                          <img
                            src={ch.avatar}
                            alt={ch.name}
                            className="w-7 h-7 rounded-full object-cover shrink-0 bg-zinc-100"
                          />
                        ) : (
                          <div className="w-7 h-7 rounded-full bg-zinc-100 text-zinc-700 text-xs font-semibold flex items-center justify-center shrink-0">
                            {ch.name.charAt(0)}
                          </div>
                        )}
                        <span>{ch.name}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-zinc-600 font-medium">{ch.platform}</td>
                    <td className="py-3.5 px-4 text-zinc-600 font-mono text-xs tabular-nums">
                      {ch.externalId}
                    </td>
                    <td className="py-3.5 px-4">
                      <select
                        value={ch.defaultWarehouseId || ""}
                        onChange={(e) => updateChannelConfig(ch.id, e.target.value)}
                        className="p-1.5 border border-zinc-200 rounded-lg text-xs bg-white text-zinc-800 outline-hidden font-medium"
                      >
                        <option value="">(Chọn kho mặc định)</option>
                        {warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        onClick={() => handleEnterSingle(ch.id)}
                        className="px-3 py-1.5 text-xs border border-zinc-200 rounded-lg text-zinc-700 hover:bg-zinc-100 active:scale-[0.98] cursor-pointer font-medium transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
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
  );
}
