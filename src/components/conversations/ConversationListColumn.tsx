"use client";

import React, { useMemo, useState, useEffect } from "react";
import Link from "next/link";
import { Search, RefreshCw, CheckCheck, Mail } from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { Tag } from "@/types";
import { CustomerAvatar } from "./CustomerAvatar";

export function ConversationListColumn() {
  const {
    conversations,
    selectedConversationId,
    selectConversation,
    toggleConversationReadStatus,
    markAllConversationsAsRead,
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
  const [displayCount, setDisplayCount] = useState(35);

  useEffect(() => {
    fetchRealFacebookConversations();
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && !document.hidden) {
        fetchRealFacebookConversations({ isBackgroundPoll: true });
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [fetchRealFacebookConversations]);

  // Reset giới hạn hiển thị khi thay đổi bộ lọc hoặc tìm kiếm
  useEffect(() => {
    setDisplayCount(35);
  }, [searchQuery, filterType, filterTagId, selectedChannelId]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    if (target.scrollTop + target.clientHeight >= target.scrollHeight - 300) {
      if (displayCount < filteredConversations.length) {
        setDisplayCount((prev) => Math.min(prev + 35, filteredConversations.length));
      }
    }
  };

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
    const list = conversations.filter((conv) => {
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

    return list.sort((a, b) => {
      const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      return timeB - timeA;
    });
  }, [conversations, selectedChannelId, filterType, filterTagId, searchQuery]);

  const tagMap = useMemo(() => {
    const map = new Map<string, Tag>();
    tags.forEach((t) => map.set(t.id, t));
    return map;
  }, [tags]);

  const totalUnreadCount = useMemo(() => {
    return conversations.filter((c) => (c.unreadCount || 0) > 0).length;
  }, [conversations]);

  return (
    <div className="w-[28%] min-w-[280px] max-w-[340px] h-full bg-white border-r border-zinc-200 flex flex-col select-none">
      {/* Top Header & Page Sync */}
      <div className="px-3.5 py-3 border-b border-zinc-200 flex items-center justify-between text-xs bg-white">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900 tracking-tight">Hộp thư</h2>
          <div className="flex items-center space-x-1.5 mt-0.5">
            <span
              className={`w-2 h-2 rounded-full ${
                facebookConnectedPage ? "bg-emerald-500 ring-2 ring-emerald-100" : "bg-zinc-400"
              }`}
            />
            <span className="text-xs text-zinc-500 truncate max-w-[170px]">
              {facebookConnectedPage ? facebookConnectedPage.name : "Chưa kết nối Fanpage"}
            </span>
          </div>
        </div>

        {facebookConnectedPage ? (
          <button
            onClick={handleSyncMeta}
            disabled={isSyncingFacebook}
            className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 active:scale-[0.98] text-zinc-800 font-medium text-xs transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${isSyncingFacebook ? "animate-spin text-blue-600" : "text-zinc-600"}`} />
            <span>{isSyncingFacebook ? "Đang tải..." : "Đồng bộ"}</span>
          </button>
        ) : (
          <Link
            href="/settings"
            className="text-blue-600 hover:text-blue-700 font-medium text-xs active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          >
            Kết nối
          </Link>
        )}
      </div>

      {syncAlert && (
        <div className="px-3 py-1.5 bg-blue-600 text-white text-xs font-medium text-center">
          {syncAlert}
        </div>
      )}

      {/* Search & Channel Selector */}
      <div className="p-3 border-b border-zinc-200 space-y-2.5 bg-white">
        {channels.length > 1 && (
          <div className="flex items-center space-x-1.5 pb-0.5">
            <select
              value={selectedChannelId}
              onChange={(e) => setSelectedChannelId(e.target.value)}
              className="w-full py-1.5 px-2.5 text-xs bg-zinc-100 hover:bg-zinc-200/70 rounded-lg text-zinc-800 font-medium border-none outline-hidden cursor-pointer transition-colors"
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
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm kiếm cuộc trò chuyện..."
            className="w-full pl-8 pr-7 py-1.5 text-xs bg-zinc-100 rounded-lg focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-blue-600 text-zinc-900 placeholder-zinc-400 border border-transparent focus:border-blue-600 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-zinc-400 hover:text-zinc-600 active:scale-[0.98]"
            >
              ×
            </button>
          )}
        </div>

        {/* Filter Quick Pills */}
        <div className="space-y-1.5">
          <div className="flex items-center space-x-1 text-xs overflow-x-auto pb-0.5 scrollbar-none">
            <button
              onClick={() => setFilterType("ALL")}
              className={`px-2.5 py-1 rounded-md whitespace-nowrap active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer tabular-nums ${
                filterType === "ALL"
                  ? "bg-zinc-900 text-white font-medium"
                  : "text-zinc-600 hover:bg-zinc-100 font-normal"
              }`}
            >
              Tất cả ({conversations.length})
            </button>

            <button
              onClick={() => setFilterType("UNREAD")}
              className={`px-2.5 py-1 rounded-md whitespace-nowrap active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer flex items-center space-x-1.5 ${
                filterType === "UNREAD"
                  ? "bg-zinc-900 text-white font-medium"
                  : "text-zinc-600 hover:bg-zinc-100 font-normal"
              }`}
            >
              <span>Chưa đọc</span>
              {totalUnreadCount > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                    filterType === "UNREAD" ? "bg-blue-500 text-white" : "bg-blue-600 text-white"
                  }`}
                >
                  {totalUnreadCount}
                </span>
              )}
            </button>

            <button
              onClick={() => setFilterType("HAS_PHONE")}
              className={`px-2.5 py-1 rounded-md whitespace-nowrap active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                filterType === "HAS_PHONE"
                  ? "bg-zinc-900 text-white font-medium"
                  : "text-zinc-600 hover:bg-zinc-100 font-normal"
              }`}
            >
              Có SĐT
            </button>

            <button
              onClick={() => setFilterType("HAS_ORDER")}
              className={`px-2.5 py-1 rounded-md whitespace-nowrap active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                filterType === "HAS_ORDER"
                  ? "bg-zinc-900 text-white font-medium"
                  : "text-zinc-600 hover:bg-zinc-100 font-normal"
              }`}
            >
              Đã tạo đơn
            </button>
          </div>

          {totalUnreadCount > 0 && (
            <div className="flex items-center justify-between text-[11px] text-zinc-500 px-0.5">
              <span>
                Có <strong className="text-blue-600 font-semibold">{totalUnreadCount}</strong> hội thoại chưa đọc
              </span>
              <button
                onClick={() => markAllConversationsAsRead(selectedChannelId)}
                className="text-blue-600 hover:text-blue-700 hover:underline active:scale-[0.98] transition-all flex items-center space-x-1 cursor-pointer font-medium"
                title="Đánh dấu tất cả là đã đọc"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Đã đọc tất cả</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Conversations List Scroll */}
      <div onScroll={handleScroll} className="flex-1 overflow-y-auto divide-y divide-zinc-100">
        {filteredConversations.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500 space-y-2">
            <p className="font-semibold text-zinc-800">Chưa có cuộc trò chuyện nào</p>
            <p className="text-xs text-zinc-400">
              Kết nối Fanpage trong phần Cài đặt và bấm &quot;Đồng bộ&quot; để tải tin nhắn thật.
            </p>
            <div className="pt-2 flex items-center justify-center space-x-2">
              {facebookConnectedPage ? (
                <button
                  onClick={handleSyncMeta}
                  className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white rounded-lg text-xs font-semibold cursor-pointer transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                >
                  Đồng bộ ngay
                </button>
              ) : (
                <Link
                  href="/settings"
                  className="px-3.5 py-2 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] text-white rounded-lg text-xs font-semibold transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                >
                  Vào Cài đặt
                </Link>
              )}
            </div>
          </div>
        ) : (
          <>
            {filteredConversations.slice(0, displayCount).map((conv) => {
              const isSelected = conv.id === selectedConversationId;
              const isUnread = (conv.unreadCount || 0) > 0;

              return (
                <div
                  key={conv.id}
                  onClick={() => selectConversation(conv.id)}
                  className={`group relative p-3 transition-colors cursor-pointer border-l-4 ${
                    isSelected
                      ? "bg-blue-50/70 border-l-blue-600"
                      : isUnread
                      ? "bg-blue-50/25 hover:bg-blue-50/60 border-l-blue-500"
                      : "bg-white hover:bg-zinc-50 border-l-transparent"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center space-x-2.5 min-w-0">
                      <div className="relative shrink-0">
                        <CustomerAvatar
                          name={conv.customerName}
                          avatar={conv.customerAvatar}
                          customerId={conv.customerId}
                          fbProfileUrl={conv.customerFbProfileUrl}
                          fbThreadUrl={conv.customerFbThreadUrl}
                          channelId={conv.channelId}
                          sizeClassName="w-10 h-10"
                          iconSizeClassName="w-3.5 h-3.5"
                          showBadge={true}
                          clickable={true}
                        />
                        {isUnread && (
                          <span
                            className="absolute -top-0.5 -right-0.5 w-3 h-3 bg-blue-600 rounded-full ring-2 ring-white shrink-0"
                            title="Tin nhắn mới chưa đọc"
                          />
                        )}
                      </div>

                      <div className="min-w-0 leading-tight">
                        <h4
                          className={`text-sm truncate ${
                            isUnread ? "font-bold text-zinc-950" : "font-medium text-zinc-700"
                          }`}
                        >
                          {conv.customerName || "Khách Facebook"}
                        </h4>
                        <p
                          className={`text-xs truncate mt-0.5 ${
                            isUnread ? "font-semibold text-zinc-900" : "text-zinc-500 font-normal"
                          }`}
                        >
                          {conv.snippet || "(Chưa có tin nhắn)"}
                        </p>
                      </div>
                    </div>

                    {/* Right column: Time, Unread pill badge, & Hover Action */}
                    <div className="flex flex-col items-end shrink-0 pt-0.5 space-y-1">
                      <span
                        className={`text-xs tabular-nums ${
                          isUnread ? "font-semibold text-blue-600" : "text-zinc-400 font-normal"
                        }`}
                      >
                        {conv.lastMessageTime || ""}
                      </span>

                      <div className="flex items-center space-x-1 min-h-[20px]">
                        {isUnread && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 text-white font-bold text-[10px] flex items-center justify-center shrink-0 shadow-2xs tabular-nums">
                            {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
                          </span>
                        )}

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleConversationReadStatus(conv.id);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1 hover:bg-zinc-200/80 text-zinc-400 hover:text-zinc-700 rounded-md transition-all cursor-pointer"
                          title={isUnread ? "Đánh dấu đã đọc" : "Đánh dấu chưa đọc"}
                        >
                          {isUnread ? (
                            <CheckCheck className="w-3.5 h-3.5 text-blue-600" />
                          ) : (
                            <Mail className="w-3.5 h-3.5 text-zinc-500" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Badges / Tags */}
                  <div className="flex items-center space-x-1.5 mt-1.5 pl-12">
                    {conv.customerPhone && (
                      <span className="text-xs px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 font-medium tabular-nums border border-zinc-200/60">
                        {conv.customerPhone}
                      </span>
                    )}
                    {conv.hasOrder && (
                      <span className="text-xs px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-medium border border-emerald-200">
                        Đã tạo đơn
                      </span>
                    )}
                    {conv.tagIds?.map((tId) => {
                      const tag = tagMap.get(tId);
                      if (!tag) return null;
                      return (
                        <span
                          key={tag.id}
                          className="text-xs px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-600"
                        >
                          {tag.name}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}

          {displayCount < filteredConversations.length && (
            <div className="p-3 text-center text-[11px] text-zinc-400 bg-zinc-50/50">
              Đang hiển thị {displayCount} / {filteredConversations.length} cuộc hội thoại (cuộn xuống để xem thêm)
            </div>
          )}
        </>
      )}
      </div>
    </div>
  );
}
