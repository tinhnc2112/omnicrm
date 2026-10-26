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
    channels,
    selectedChannelId,
    setSelectedChannelId,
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
    <div className="w-[28%] min-w-[280px] max-w-[340px] h-full bg-white border-r border-[#e4e6eb] flex flex-col select-none">
      {/* Top Header & Page Sync */}
      <div className="px-3.5 py-2.5 border-b border-[#e4e6eb] flex items-center justify-between text-xs bg-white">
        <div>
          <h2 className="text-sm font-bold text-[#050505]">Hộp thư</h2>
          <div className="flex items-center space-x-1.5 mt-0.5">
            <span
              className={`w-2 h-2 rounded-full ${
                facebookConnectedPage ? "bg-emerald-500" : "bg-zinc-400"
              }`}
            />
            <span className="text-[11px] text-[#65676b] truncate max-w-[170px]">
              {facebookConnectedPage ? facebookConnectedPage.name : "Chưa kết nối Fanpage"}
            </span>
          </div>
        </div>

        {facebookConnectedPage ? (
          <button
            onClick={handleSyncMeta}
            disabled={isSyncingFacebook}
            className="flex items-center space-x-1 px-2.5 py-1 rounded-md border border-[#ced0d4] bg-white hover:bg-[#f0f2f5] text-[#050505] font-semibold text-[11px] transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${isSyncingFacebook ? "animate-spin text-[#0084ff]" : ""}`} />
            <span>{isSyncingFacebook ? "Đang tải..." : "Đồng bộ"}</span>
          </button>
        ) : (
          <Link
            href="/settings"
            className="text-[#0084ff] hover:underline font-semibold text-xs"
          >
            Kết nối
          </Link>
        )}
      </div>

      {syncAlert && (
        <div className="px-3 py-1.5 bg-[#0084ff] text-white text-[11px] font-medium text-center">
          {syncAlert}
        </div>
      )}

      {/* Search & Channel Selector */}
      <div className="p-2.5 border-b border-[#e4e6eb] space-y-2 bg-white">
        {channels.length > 1 && (
          <div className="flex items-center space-x-1.5 pb-1">
            <select
              value={selectedChannelId}
              onChange={(e) => setSelectedChannelId(e.target.value)}
              className="w-full py-1 px-2 text-xs bg-[#f0f2f5] hover:bg-[#e4e6eb] rounded-lg text-[#050505] font-medium border-none outline-hidden cursor-pointer transition-colors"
            >
              <option value="ALL">🌐 Tất cả các trang ({channels.length} trang gộp)</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  📄 {ch.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#65676b]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm kiếm trên Messenger..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#f0f2f5] rounded-full focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-[#0084ff] text-[#050505] placeholder-[#65676b]"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#65676b] hover:text-[#050505]"
            >
              ×
            </button>
          )}
        </div>

        {/* Filter Quick Pills */}
        <div className="flex items-center space-x-1 text-[11px] overflow-x-auto pb-0.5">
          <button
            onClick={() => setFilterType("ALL")}
            className={`px-2.5 py-0.5 rounded-full whitespace-nowrap transition-colors cursor-pointer ${
              filterType === "ALL"
                ? "bg-[#e7f3ff] text-[#0084ff] font-semibold"
                : "text-[#65676b] hover:bg-[#f0f2f5]"
            }`}
          >
            Tất cả ({conversations.length})
          </button>
          <button
            onClick={() => setFilterType("UNREAD")}
            className={`px-2.5 py-0.5 rounded-full whitespace-nowrap transition-colors cursor-pointer ${
              filterType === "UNREAD"
                ? "bg-[#e7f3ff] text-[#0084ff] font-semibold"
                : "text-[#65676b] hover:bg-[#f0f2f5]"
            }`}
          >
            Chưa đọc
          </button>
          <button
            onClick={() => setFilterType("HAS_PHONE")}
            className={`px-2.5 py-0.5 rounded-full whitespace-nowrap transition-colors cursor-pointer ${
              filterType === "HAS_PHONE"
                ? "bg-[#e7f3ff] text-[#0084ff] font-semibold"
                : "text-[#65676b] hover:bg-[#f0f2f5]"
            }`}
          >
            Có SĐT
          </button>
          <button
            onClick={() => setFilterType("HAS_ORDER")}
            className={`px-2.5 py-0.5 rounded-full whitespace-nowrap transition-colors cursor-pointer ${
              filterType === "HAS_ORDER"
                ? "bg-[#e7f3ff] text-[#0084ff] font-semibold"
                : "text-[#65676b] hover:bg-[#f0f2f5]"
            }`}
          >
            Đã tạo đơn
          </button>
        </div>
      </div>

      {/* Conversations List Scroll */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#f0f2f5]">
        {filteredConversations.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#65676b] space-y-2">
            <p className="font-semibold text-[#050505]">Chưa có cuộc trò chuyện nào</p>
            <p className="text-[11px] text-[#65676b]">
              Kết nối Fanpage trong phần Cài đặt và bấm &quot;Đồng bộ&quot; để tải tin nhắn thật.
            </p>
            <div className="pt-2 flex items-center justify-center space-x-2">
              {facebookConnectedPage ? (
                <button
                  onClick={handleSyncMeta}
                  className="px-3 py-1.5 bg-[#0084ff] hover:bg-[#0073e6] text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Đồng bộ ngay
                </button>
              ) : (
                <Link
                  href="/settings"
                  className="px-3 py-1.5 bg-[#0084ff] hover:bg-[#0073e6] text-white rounded-lg text-xs font-semibold"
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
                className={`p-3 transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-[#e7f3ff]"
                    : "hover:bg-[#f2f2f2]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center space-x-2.5 min-w-0">
                    <div className="relative shrink-0">
                      {conv.customerAvatar ? (
                        <img
                          src={conv.customerAvatar}
                          alt={conv.customerName}
                          className="w-10 h-10 rounded-full object-cover bg-[#e4e6eb]"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-[#e4e6eb] text-[#050505] text-xs font-bold flex items-center justify-center">
                          {conv.customerName ? conv.customerName.charAt(0).toUpperCase() : "K"}
                        </div>
                      )}
                      {/* Facebook Messenger small badge */}
                      <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#0084ff] text-white flex items-center justify-center text-[9px] font-black border border-white">
                        ~
                      </span>
                    </div>

                    <div className="min-w-0 leading-tight">
                      <h4
                        className={`text-[13px] truncate ${
                          conv.unreadCount > 0 ? "font-bold text-[#050505]" : "font-semibold text-[#050505]"
                        }`}
                      >
                        {conv.customerName || "Khách Facebook"}
                      </h4>
                      <p
                        className={`text-[12px] truncate mt-0.5 ${
                          conv.unreadCount > 0 ? "font-semibold text-[#050505]" : "text-[#65676b]"
                        }`}
                      >
                        {conv.snippet || "(Chưa có tin nhắn)"}
                      </p>
                    </div>
                  </div>

                  <span className="text-[11px] text-[#65676b] shrink-0 pt-0.5">
                    {conv.lastMessageTime || ""}
                  </span>
                </div>

                {/* Badges / Tags */}
                <div className="flex items-center space-x-1.5 mt-1.5 pl-12">
                  {conv.customerPhone && (
                    <span className="text-[10px] px-2 py-0.2 rounded-full bg-[#f0f2f5] text-[#050505] font-medium border border-[#ced0d4]/60">
                      {conv.customerPhone}
                    </span>
                  )}
                  {conv.hasOrder && (
                    <span className="text-[10px] px-2 py-0.2 rounded-full bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">
                      Đã tạo đơn
                    </span>
                  )}
                  {conv.tagIds?.map((tId) => {
                    const tag = tagMap.get(tId);
                    if (!tag) return null;
                    return (
                      <span
                        key={tag.id}
                        className="text-[10px] px-2 py-0.2 rounded-full bg-[#f0f2f5] text-[#65676b]"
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
