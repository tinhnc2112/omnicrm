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
    <div className="min-h-[calc(100vh-48px)] bg-zinc-50 p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-base font-semibold text-zinc-900 tracking-tight">
            Quản lý Trang & Gộp Trang
          </h1>
          <p className="text-xs text-zinc-500">
            Cấu hình kho mặc định cho từng Fanpage và gộp nhiều trang vào một hộp thư chung
          </p>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={handleEnterCombined}
            className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded text-xs font-medium cursor-pointer transition-colors"
          >
            Trực chat gộp ({selectedIds.length} trang)
          </button>
          <Link
            href="/settings"
            className="px-3 py-1.5 border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 rounded text-xs font-medium flex items-center space-x-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Kết nối Fanpage mới</span>
          </Link>
        </div>
      </div>

      {/* Pages List */}
      <div className="bg-white rounded-lg border border-zinc-200 overflow-hidden">
        <div className="p-3 border-b border-zinc-200 flex items-center justify-between text-xs text-zinc-500">
          <span>
            Đã chọn {selectedIds.length}/{channels.length} trang để gộp hộp thư
          </span>
          <button
            onClick={() =>
              setSelectedIds(selectedIds.length === channels.length ? [] : channels.map((c) => c.id))
            }
            className="text-zinc-700 hover:underline font-medium cursor-pointer"
          >
            {selectedIds.length === channels.length ? "Bỏ chọn tất cả" : "Chọn tất cả"}
          </button>
        </div>

        {channels.length === 0 ? (
          <div className="p-12 text-center text-xs text-zinc-400 space-y-2">
            <p className="font-medium text-zinc-700">Chưa có Fanpage nào được kết nối</p>
            <p className="text-[11px] text-zinc-400">
              Vui lòng vào mục Cài đặt và nhập Page Access Token để kết nối Fanpage của bạn.
            </p>
            <Link
              href="/settings"
              className="mt-2 inline-block px-3 py-1.5 bg-zinc-900 text-white rounded text-xs font-medium"
            >
              Vào Cài đặt kết nối Fanpage
            </Link>
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50/70 border-b border-zinc-200 text-zinc-500 font-medium">
              <tr>
                <th className="py-2.5 px-4 w-10">Gộp</th>
                <th className="py-2.5 px-4">Tên Fanpage</th>
                <th className="py-2.5 px-4">Nền tảng</th>
                <th className="py-2.5 px-4">Page ID</th>
                <th className="py-2.5 px-4">Kho xuất hàng mặc định</th>
                <th className="py-2.5 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {channels.map((ch) => {
                const isChecked = selectedIds.includes(ch.id);
                return (
                  <tr key={ch.id} className="hover:bg-zinc-50/50">
                    <td className="py-2.5 px-4">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => togglePageSelect(ch.id)}
                        className="rounded border-zinc-300 cursor-pointer"
                      />
                    </td>
                    <td className="py-2.5 px-4 font-medium text-zinc-900">
                      <div className="flex items-center space-x-2">
                        {ch.avatar ? (
                          <img
                            src={ch.avatar}
                            alt={ch.name}
                            className="w-6 h-6 rounded-full object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-6 h-6 rounded-full bg-zinc-200 text-zinc-700 text-[10px] font-medium flex items-center justify-center shrink-0">
                            {ch.name.charAt(0)}
                          </div>
                        )}
                        <span>{ch.name}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-zinc-500">{ch.platform}</td>
                    <td className="py-2.5 px-4 text-zinc-500 font-mono text-[11px]">
                      {ch.externalId}
                    </td>
                    <td className="py-2.5 px-4">
                      <select
                        value={ch.defaultWarehouseId || ""}
                        onChange={(e) => updateChannelConfig(ch.id, e.target.value)}
                        className="p-1 border border-zinc-200 rounded text-xs bg-white text-zinc-800 outline-hidden"
                      >
                        <option value="">(Chọn kho mặc định)</option>
                        {warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        onClick={() => handleEnterSingle(ch.id)}
                        className="px-2.5 py-1 text-xs border border-zinc-200 rounded text-zinc-700 hover:bg-zinc-100 cursor-pointer font-medium"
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
