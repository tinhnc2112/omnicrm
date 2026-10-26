"use client";

import React, { useMemo, useState } from "react";
import {
  Search,
  Filter,
  CheckCircle2,
  PhoneCall,
  ShoppingCart,
  Calendar,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { Tag } from "@/types";
import { DateRangePickerModal } from "@/components/modals/DateRangePickerModal";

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
  } = useCrmStore();

  const [isDateModalOpen, setIsDateModalOpen] = useState(false);
  const [dateRangeLabel, setDateRangeLabel] = useState("Hôm nay");

  const filteredConversations = useMemo(() => {
    return conversations.filter((conv) => {
      // 1. Channel filter
      if (selectedChannelId !== "ALL" && conv.channelId !== selectedChannelId) {
        return false;
      }

      // 2. Type filter
      if (filterType === "UNREAD" && conv.unreadCount === 0) return false;
      if (filterType === "HAS_PHONE" && !conv.hasPhone) return false;
      if (filterType === "HAS_ORDER" && !conv.hasOrder) return false;

      // 3. Tag filter
      if (filterTagId && !conv.tagIds.includes(filterTagId)) return false;

      // 4. Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = conv.customerName.toLowerCase().includes(q);
        const matchSnippet = conv.snippet.toLowerCase().includes(q);
        const matchPhone = conv.customerPhone?.includes(q);
        return matchName || matchSnippet || matchPhone;
      }

      return true;
    });
  }, [
    conversations,
    selectedChannelId,
    filterType,
    filterTagId,
    searchQuery,
  ]);

  const tagMap = useMemo(() => {
    const map = new Map<string, Tag>();
    tags.forEach((t) => map.set(t.id, t));
    return map;
  }, [tags]);

  return (
    <>
      <div className="w-[28%] min-w-[290px] max-w-[360px] h-full bg-white border-r border-gray-200 flex flex-col select-none">
        {/* 1. Header & Search Input */}
        <div className="p-2.5 border-b border-gray-200 space-y-2 bg-gray-50/50">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo Tên, SĐT, Tin nhắn..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-gray-200 rounded-md focus:outline-hidden focus:ring-1 focus:ring-blue-500 text-gray-800 placeholder-gray-400"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-600"
              >
                ×
              </button>
            )}
          </div>

          {/* Filter Quick Chips */}
          <div className="flex items-center space-x-1 text-[11px] font-medium overflow-x-auto pb-0.5 scrollbar-none">
            <button
              onClick={() => setFilterType("ALL")}
              className={`px-2 py-0.5 rounded-sm whitespace-nowrap transition-colors ${
                filterType === "ALL"
                  ? "bg-blue-600 text-white font-semibold"
                  : "bg-white text-gray-600 border border-gray-200 hover:bg-gray-100"
              }`}
            >
              Tất cả ({conversations.length})
            </button>
            <button
              onClick={() => setFilterType("UNREAD")}
              className={`px-2 py-0.5 rounded-sm whitespace-nowrap transition-colors ${
                filterType === "UNREAD"
                  ? "bg-blue-600 text-white font-semibold"
                  : "bg-white text-gray-600 border border-gray-200 hover:bg-gray-100"
              }`}
            >
              Chưa đọc
            </button>
            <button
              onClick={() => setFilterType("HAS_PHONE")}
              className={`px-2 py-0.5 rounded-sm whitespace-nowrap transition-colors flex items-center space-x-1 ${
                filterType === "HAS_PHONE"
                  ? "bg-amber-600 text-white font-semibold"
                  : "bg-white text-amber-700 border border-amber-200 hover:bg-amber-50"
              }`}
            >
              <PhoneCall className="w-2.5 h-2.5" />
              <span>Có SĐT</span>
            </button>
            <button
              onClick={() => setFilterType("HAS_ORDER")}
              className={`px-2 py-0.5 rounded-sm whitespace-nowrap transition-colors flex items-center space-x-1 ${
                filterType === "HAS_ORDER"
                  ? "bg-emerald-600 text-white font-semibold"
                  : "bg-white text-emerald-700 border border-emerald-200 hover:bg-emerald-50"
              }`}
            >
              <ShoppingCart className="w-2.5 h-2.5" />
              <span>Đã tạo đơn</span>
            </button>
          </div>

          {/* Filter by Tag Dropdown & Date Picker Trigger (Theo Cột 1, Ảnh 7 Pancake) */}
          <div className="flex items-center justify-between text-[11px] text-gray-500 pt-0.5">
            {/* Date-Picker Popover Button */}
            <button
              onClick={() => setIsDateModalOpen(true)}
              className="flex items-center space-x-1 px-2 py-0.5 bg-white border border-gray-200 rounded text-gray-700 hover:border-blue-500 hover:text-blue-600 font-semibold transition-colors"
            >
              <Calendar className="w-3 h-3 text-blue-600" />
              <span>{dateRangeLabel}</span>
            </button>

            {/* Tag selector */}
            <div className="flex items-center space-x-1">
              <Filter className="w-3 h-3 text-gray-400" />
              <select
                value={filterTagId || ""}
                onChange={(e) => setFilterTagId(e.target.value ? e.target.value : null)}
                className="text-[11px] bg-white border border-gray-200 rounded px-1.5 py-0.5 outline-hidden text-gray-700 cursor-pointer font-medium max-w-[120px] truncate"
              >
                <option value="">Tất cả thẻ</option>
                {tags.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* 2. Conversations List Scroll Container */}
        <div className="flex-1 overflow-y-auto divide-y divide-gray-100">
          {filteredConversations.length === 0 ? (
            <div className="p-6 text-center text-xs text-gray-400">
              Không tìm thấy hội thoại phù hợp
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const isSelected = conv.id === selectedConversationId;

              return (
                <div
                  key={conv.id}
                  onClick={() => selectConversation(conv.id)}
                  className={`p-3 cursor-pointer transition-all relative flex space-x-2.5 items-start ${
                    isSelected
                      ? "bg-blue-50/70 border-l-4 border-blue-600 pl-2 shadow-xs"
                      : "hover:bg-gray-50 border-l-4 border-transparent"
                  }`}
                >
                  {/* Avatar with Platform & Online Indicator */}
                  <div className="relative shrink-0">
                    <img
                      src={conv.customerAvatar}
                      alt={conv.customerName}
                      className="w-10 h-10 rounded-full object-cover ring-1 ring-gray-200"
                    />
                    {/* Platform icon badge */}
                    <div
                      className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center text-[9px] text-white font-bold ring-1 ring-white ${
                        conv.platform === "FACEBOOK" ? "bg-blue-600" : "bg-sky-500"
                      }`}
                      title={conv.platform === "FACEBOOK" ? "Facebook Fanpage" : "Zalo Official Account"}
                    >
                      {conv.platform === "FACEBOOK" ? "f" : "Z"}
                    </div>
                  </div>

                  {/* Content Details */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-xs font-bold text-gray-900 truncate">
                        {conv.customerName}
                      </span>
                      <span className="text-[10px] text-gray-400 shrink-0 ml-1">
                        {conv.lastMessageTime}
                      </span>
                    </div>

                    {/* Message Snippet */}
                    <p
                      className={`text-xs truncate leading-snug mb-1.5 ${
                        conv.unreadCount > 0 ? "font-semibold text-gray-900" : "text-gray-500"
                      }`}
                    >
                      {conv.snippet}
                    </p>

                    {/* Status Badges & Quick Tags */}
                    <div className="flex items-center justify-between flex-wrap gap-1">
                      <div className="flex items-center space-x-1 flex-wrap gap-y-1">
                        {/* Has Phone Badge */}
                        {conv.hasPhone && (
                          <span className="inline-flex items-center space-x-0.5 text-[9px] font-bold bg-amber-100 text-amber-800 px-1 py-0.2 rounded border border-amber-300">
                            <PhoneCall className="w-2.5 h-2.5" />
                            <span>{conv.customerPhone || "Có SĐT"}</span>
                          </span>
                        )}

                        {/* Has Order Badge */}
                        {conv.hasOrder && (
                          <span className="inline-flex items-center space-x-0.5 text-[9px] font-bold bg-emerald-100 text-emerald-800 px-1 py-0.2 rounded border border-emerald-300">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            <span>Đã lên đơn</span>
                          </span>
                        )}

                        {/* Conversation Tags */}
                        {conv.tagIds.map((tId) => {
                          const tag = tagMap.get(tId);
                          if (!tag) return null;
                          return (
                            <span
                              key={tId}
                              className={`text-[9px] font-semibold px-1.5 py-0.2 rounded ${tag.bgColor} ${tag.textColor}`}
                            >
                              {tag.name}
                            </span>
                          );
                        })}
                      </div>

                      {/* Unread Message Pill */}
                      {conv.unreadCount > 0 && (
                        <span className="bg-red-500 text-white text-[10px] font-extrabold px-1.5 py-0.2 rounded-full shrink-0">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Date Picker Modal */}
      <DateRangePickerModal
        isOpen={isDateModalOpen}
        onClose={() => setIsDateModalOpen(false)}
        onApply={(label) => setDateRangeLabel(label)}
        initialPreset={dateRangeLabel}
      />
    </>
  );
}
