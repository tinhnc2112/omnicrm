"use client";

import React, { useMemo, useState, useEffect } from "react";
import Link from "next/link";
import { Search, RefreshCw } from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { Tag } from "@/types";

export function ConversationListColumn() {
  const {
    conversations,
    selectedConversationId,
    selectConversation,
    searchQuery,
    setSearchQuery,
    filterType,
    setFilterType,
    filterTagId,
    setFilterTagId,
    selectedChannelId,
    tags,
    isSyncingFacebook,
    facebookConnectedPage,
    fetchRealFacebookConversations,
    syncRealFacebookNow,
  } = useCrmStore();

  const [syncAlert, setSyncAlert] = useState<string | null>(null);

  useEffect(() => {
    fetchRealFacebookConversations();
    const interval = setInterval(() => {
      fetchRealFacebookConversations();
    }, 6000);
    return () => clearInterval(interval);
  }, [fetchRealFacebookConversations]);

  const handleSyncMeta = async () => {
    const res = await syncRealFacebookNow();
    if (res.success) {
      setSyncAlert(`Đã đồng bộ ${res.count ?? 0} cuộc trò chuyện`);
      setTimeout(() => setSyncAlert(null), 3000);
    } else {
      setSyncAlert(res.error || "Không thể đồng bộ");
      setTimeout(() => setSyncAlert(null), 4000);
    }
  };

  const filteredConversations = useMemo(() => {
    return conversations.filter((conv) => {
      if (selectedChannelId !== "ALL" && conv.channelId !== selectedChannelId) {
        return false;
      }
      if (filterType === "UNREAD" && conv.unreadCount === 0) return false;
      if (filterType === "HAS_PHONE" && !conv.hasPhone) return false;
      if (filterType === "HAS_ORDER" && !conv.hasOrder) return false;
      if (filterTagId && !conv.tagIds.includes(filterTagId)) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = conv.customerName.toLowerCase().includes(q);
        const matchSnippet = conv.snippet.toLowerCase().includes(q);
        const matchPhone = conv.customerPhone?.includes(q);
        return matchName || matchSnippet || matchPhone;
      }

      return true;
    });
  }, [conversations, selectedChannelId, filterType, filterTagId, searchQuery]);

  const tagMap = useMemo(() => {
    const map = new Map<string, Tag>();
    tags.forEach((t) => map.set(t.id, t));
    return map;
  }, [tags]);

  return (
    <div className="w-[28%] min-w-[280px] max-w-[340px] h-full bg-white border-r border-zinc-200 flex flex-col select-none">
      {/* Top Sync & Status Bar */}
      <div className="px-3 py-2 border-b border-zinc-200 flex items-center justify-between text-xs bg-zinc-50/50">
        <div className="flex items-center space-x-1.5 truncate">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              facebookConnectedPage ? "bg-emerald-500" : "bg-zinc-400"
            }`}
          />
          <span className="font-medium text-zinc-800 truncate">
            {facebookConnectedPage ? facebookConnectedPage.name : "Chưa kết nối Fanpage"}
          </span>
        </div>

        {facebookConnectedPage ? (
          <button
            onClick={handleSyncMeta}
            disabled={isSyncingFacebook}
            className="flex items-center space-x-1 px-2 py-0.5 rounded border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 font-medium text-[11px] transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${isSyncingFacebook ? "animate-spin text-zinc-700" : ""}`} />
            <span>{isSyncingFacebook ? "Đang đồng bộ..." : "Đồng bộ"}</span>
          </button>
        ) : (
          <Link
            href="/settings"
            className="text-zinc-600 hover:text-zinc-900 font-medium text-[11px] underline"
          >
            Kết nối
          </Link>
        )}
      </div>

      {syncAlert && (
        <div className="px-3 py-1.5 bg-zinc-900 text-white text-[11px] font-medium transition-all">
          {syncAlert}
        </div>
      )}

      {/* Search Input */}
      <div className="p-2.5 border-b border-zinc-200 space-y-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tên, SĐT, tin nhắn..."
            className="w-full pl-8 pr-3 py-1 text-xs bg-zinc-50 border border-zinc-200 rounded focus:bg-white focus:outline-hidden focus:border-zinc-400 text-zinc-800 placeholder-zinc-400"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-zinc-400 hover:text-zinc-600"
            >
              ×
            </button>
          )}
        </div>

        {/* Filter Tabs */}
        <div className="flex items-center space-x-1 text-[11px]">
          <button
            onClick={() => setFilterType("ALL")}
            className={`px-2 py-0.5 rounded transition-colors ${
              filterType === "ALL"
                ? "bg-zinc-900 text-white font-medium"
                : "text-zinc-600 hover:bg-zinc-100"
            }`}
          >
            Tất cả ({conversations.length})
          </button>
          <button
            onClick={() => setFilterType("UNREAD")}
            className={`px-2 py-0.5 rounded transition-colors ${
              filterType === "UNREAD"
                ? "bg-zinc-900 text-white font-medium"
                : "text-zinc-600 hover:bg-zinc-100"
            }`}
          >
            Chưa đọc
          </button>
          <button
            onClick={() => setFilterType("HAS_PHONE")}
            className={`px-2 py-0.5 rounded transition-colors ${
              filterType === "HAS_PHONE"
                ? "bg-zinc-900 text-white font-medium"
                : "text-zinc-600 hover:bg-zinc-100"
            }`}
          >
            Có SĐT
          </button>
          <button
            onClick={() => setFilterType("HAS_ORDER")}
            className={`px-2 py-0.5 rounded transition-colors ${
              filterType === "HAS_ORDER"
                ? "bg-zinc-900 text-white font-medium"
                : "text-zinc-600 hover:bg-zinc-100"
            }`}
          >
            Đã có đơn
          </button>
        </div>
      </div>

      {/* Conversations List */}
      <div className="flex-1 overflow-y-auto divide-y divide-zinc-100">
        {filteredConversations.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500 space-y-2">
            <p className="font-medium text-zinc-700">Chưa có hội thoại nào</p>
            <p className="text-[11px] text-zinc-400">
              Kết nối Fanpage trong phần Cài đặt và bấm &quot;Đồng bộ&quot; để tải tin nhắn thật.
            </p>
            <div className="pt-2 flex items-center justify-center space-x-2">
              {facebookConnectedPage ? (
                <button
                  onClick={handleSyncMeta}
                  className="px-3 py-1 bg-zinc-900 hover:bg-zinc-800 text-white rounded text-xs font-medium cursor-pointer"
                >
                  Đồng bộ ngay
                </button>
              ) : (
                <Link
                  href="/settings"
                  className="px-3 py-1 bg-zinc-900 hover:bg-zinc-800 text-white rounded text-xs font-medium"
                >
                  Vào Cài đặt
                </Link>
              )}
            </div>
          </div>
        ) : (
          filteredConversations.map((conv) => {
            const isSelected = conv.id === selectedConversationId;
            return (
              <div
                key={conv.id}
                onClick={() => selectConversation(conv.id)}
                className={`p-3 transition-colors cursor-pointer border-l-2 ${
                  isSelected
                    ? "bg-zinc-100/80 border-zinc-900"
                    : "border-transparent hover:bg-zinc-50/70"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center space-x-2 min-w-0">
                    {conv.customerAvatar ? (
                      <img
                        src={conv.customerAvatar}
                        alt={conv.customerName}
                        className="w-8 h-8 rounded-full object-cover shrink-0 bg-zinc-200"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-zinc-200 text-zinc-700 text-xs font-medium flex items-center justify-center shrink-0">
                        {conv.customerName ? conv.customerName.charAt(0).toUpperCase() : "K"}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h4 className="text-xs font-medium text-zinc-900 truncate">
                        {conv.customerName || "Khách hàng"}
                      </h4>
                      <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                        {conv.snippet || "(Chưa có tin nhắn)"}
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] text-zinc-400 shrink-0">
                    {conv.lastMessageTime || ""}
                  </span>
                </div>

                {/* Tags & Badges */}
                <div className="flex items-center space-x-1 mt-1.5 pl-10">
                  {conv.customerPhone && (
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-zinc-100 text-zinc-600 font-normal">
                      {conv.customerPhone}
                    </span>
                  )}
                  {conv.hasOrder && (
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-zinc-100 text-zinc-800 font-medium">
                      Đã có đơn
                    </span>
                  )}
                  {conv.tagIds?.map((tId) => {
                    const tag = tagMap.get(tId);
                    if (!tag) return null;
                    return (
                      <span
                        key={tag.id}
                        className="text-[10px] px-1.5 py-0.2 rounded bg-zinc-100 text-zinc-600"
                      >
                        {tag.name}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
