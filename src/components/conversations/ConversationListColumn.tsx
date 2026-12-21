"use client";

import React, { useMemo, useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  RefreshCw,
  CheckCheck,
  Mail,
  MessageSquare,
  Megaphone,
  ChevronLeft,
  ChevronDown,
  SlidersHorizontal,
  Rows3,
  Phone,
  Reply,
  Check,
  Globe,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";
import { Conversation, Tag } from "@/types";
import { CustomerAvatar } from "./CustomerAvatar";
import { formatListTime, formatMessageTooltip } from "@/lib/messageTime";


// Hang hoi thoai memo: poll chi render lai hang co du lieu doi (conv
// object moi), cac hang khac giu nguyen.
const ConversationRow = React.memo(function ConversationRow({
  conv,
  isSelected,
  density,
  tagMap,
  onSelect,
  onToggleRead,
}: {
  conv: Conversation;
  isSelected: boolean;
  density: "comfortable" | "compact";
  tagMap: Map<string, Tag>;
  onSelect: (id: string) => void;
  onToggleRead: (id: string) => void;
}) {
    const isUnread = (conv.unreadCount || 0) > 0;
  // Tin cuoi la tin Trang gui va khach da doc toi moc do thi hien "Da xem"
  const isSeen =
    conv.lastMessageSenderType === "AGENT" &&
    (conv.lastReadAt || 0) > 0 &&
    (conv.lastAgentMessageAt || 0) > 0 &&
    (conv.lastReadAt || 0) >= (conv.lastAgentMessageAt || 0);

  return (
    <div
      onClick={() => onSelect(conv.id)}
      role="button"
      tabIndex={0}
      aria-label={`Mở hội thoại ${conv.customerName || "Khách Facebook"}`}
      aria-current={isSelected ? "true" : undefined}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(conv.id);
        }
      }}
      className={`group relative transition-colors cursor-pointer border-l-4 ${
        density === "compact" ? "max-md:py-1.5 max-md:px-3 md:p-3" : "p-3"
      } ${
        isSelected && isUnread
          ? "bg-[#A9D6FF] border-l-[#0057B8] shadow-[inset_0_0_0_2px_#0071E3]"
          : isSelected
          ? "bg-[#E3E3E8] border-l-[#6E6E73] shadow-[inset_0_0_0_1px_#C7C7CC]"
          : isUnread
          ? "bg-[#CFE8FF] hover:bg-[#BFDEFF] border-l-[#0057B8] shadow-[inset_0_-1px_0_#A9D3F7]"
          : "bg-white hover:bg-[#F5F5F7] border-l-transparent"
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
              sizeClassName={
                density === "compact" ? "w-9 h-9 md:w-10 md:h-10" : "w-12 h-12 md:w-10 md:h-10"
              }
              iconSizeClassName="w-3.5 h-3.5"
              showBadge={true}
              // Khong cho avatar chan tap: bam vao avatar cung phai
              // chon hoi thoai nhu bam cho khac trong hang (truoc
              // day avatar mo tab Facebook moi, chet 1 vung 40px).
              clickable={false}
            />
          </div>

          <div className="min-w-0 leading-tight">
            <h4
              className={`text-sm max-md:text-base truncate flex items-center gap-1.5 ${
                isUnread
                  ? "font-bold text-[#1D1D1F]"
                  : "font-medium max-md:font-bold text-[#515154]"
              }`}
            >
              {conv.kind === "comment" && (
                <MessageSquare
                  className="w-3.5 h-3.5 shrink-0 text-[#0071E3]"
                  aria-label="Bình luận trên bài viết"
                />
              )}
              <span className="truncate">{conv.customerName || "Khách Facebook"}</span>
            </h4>
            <p
              className={`text-xs truncate mt-0.5 max-md:flex max-md:items-center max-md:gap-1.5 max-md:text-[13px] ${
                isUnread ? "font-semibold text-[#1D1D1F]" : "text-[#6E6E73] font-normal"
              }`}
            >
              <Reply className="w-3.5 h-3.5 shrink-0 text-[#86868B] md:hidden" />
              <span className="truncate min-w-0">{conv.snippet || "(Chưa có tin nhắn)"}</span>
            </p>
          </div>
        </div>

        {/* Right column: Time, Unread pill badge, & Hover Action */}
        <div className="flex flex-col items-end shrink-0 pt-0.5 space-y-1">
          <span
            className={`text-xs tabular-nums ${
              isUnread ? "font-bold text-[#0057B8]" : "font-normal text-[#86868B]"
            }`}
            title={formatMessageTooltip(conv.lastMessageAt || conv.updatedAt) || undefined}
          >
            {formatListTime(conv.lastMessageAt || conv.updatedAt || conv.lastMessageTime)}
          </span>

          {isSeen && (
            <span className="text-[10px] text-[#86868B] tabular-nums">✓✓ Đã xem</span>
          )}

          {/* Mobile kieu Pancake: badge do tron + phong bi
              (cam = chua doc, xam = da doc) + dien thoai xanh la
              neu co SDT (bam goi tel: that). */}
          <div className="md:hidden flex flex-col items-end gap-1">
            {isUnread && (
              <span className="min-w-6 h-6 px-1.5 rounded-full bg-[#D70015] text-white text-xs font-bold shadow-sm flex items-center justify-center">
                {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
              </span>
            )}
            <span className="flex items-center gap-1.5">
              {conv.customerPhone && (
                <a
                  href={`tel:${conv.customerPhone.replace(/[^+\d]/g, "")}`}
                  onClick={(e) => e.stopPropagation()}
                  title={`Gọi ${conv.customerPhone}`}
                  className="flex items-center justify-center active:scale-90"
                >
                  <Phone className="w-5 h-5 text-[#22C55E]" fill="currentColor" />
                </a>
              )}
              <Mail
                className={`w-5 h-5 ${isUnread ? "text-[#F97316]" : "text-[#9CA3AF]"}`}
                fill="currentColor"
              />
            </span>
          </div>

          <div className="flex items-center space-x-1 min-h-[20px] max-md:hidden">
            {isUnread && (
              <span
                className="min-w-6 h-6 px-1.5 rounded-full bg-[#0057B8] text-white text-xs font-bold tabular-nums shadow-sm flex items-center justify-center shrink-0"
                title={`${conv.unreadCount} tin chưa đọc`}
              >
                {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
              </span>
            )}

            <button
              onClick={(e) => {
                e.stopPropagation();
                onToggleRead(conv.id);
              }}
              // Chi hien tren desktop (hien khi hover). Tren dien
              // thoai khong co hover nen nut nay vo hinh nhung
              // van chiem 36x36px va chan tap mo hoi thoai.
              className="opacity-0 group-hover:opacity-100 w-9 h-9 hidden md:flex items-center justify-center hover:bg-zinc-200/80 text-[#86868B] hover:text-[#424245] rounded-full transition-all cursor-pointer"
              title={isUnread ? "Đánh dấu đã đọc" : "Đánh dấu chưa đọc"}
            >
              {isUnread ? (
                <CheckCheck className="w-4 h-4 text-[#424245]" />
              ) : (
                <Mail className="w-4 h-4 text-[#6E6E73]" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Badges / Tags — mobile chi giu chip "Binh luan" va "Da tao don"
          (SĐT da co icon dien thoai xanh o cot phai, tag chi hien desktop). */}
      <div className="flex items-center space-x-1.5 mt-1.5 pl-12 empty:hidden">
        {conv.kind === "comment" && (
          <span
            className={`flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-md font-medium whitespace-nowrap ${
              conv.sourceKind === "ad_comment" || conv.sourceKind === "dark_post_comment"
                ? "bg-amber-50 text-amber-700"
                : "bg-[#E8F1FC] text-[#0071E3]"
            }`}
            title={
              conv.adInfo?.adNames?.length
                ? `Quảng cáo: ${conv.adInfo.adNames.join(", ")}${conv.adInfo.campaignNames?.length ? ` • Chiến dịch: ${conv.adInfo.campaignNames.join(", ")}` : ""}`
                : undefined
            }
          >
            {conv.sourceKind === "ad_comment" || conv.sourceKind === "dark_post_comment" ? (
              <Megaphone className="w-3 h-3" />
            ) : (
              <MessageSquare className="w-3 h-3" />
            )}
            {conv.sourceKind === "ad_comment"
              ? "Quảng cáo"
              : conv.sourceKind === "dark_post_comment"
                ? "Bài ẩn quảng cáo"
                : "Bình luận"}
          </span>
        )}
        {(conv.adInfo?.adNames?.[0] || conv.adInfo?.campaignNames?.[0]) && (
          <span className="text-[10px] text-[#86868B] truncate max-w-[140px] max-md:hidden">
            {conv.adInfo.adNames?.[0] || conv.adInfo.campaignNames?.[0]}
          </span>
        )}
        {conv.customerPhone && (
          <span className="text-[10px] text-[#86868B] tabular-nums max-md:hidden">
            {conv.customerPhone}
          </span>
        )}
        {conv.hasOrder && (
          <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            Đã tạo đơn
          </span>
        )}
        {conv.tagIds?.map((tId) => {
          const tag = tagMap.get(tId);
          if (!tag) return null;
          return (
            <span
              key={tag.id}
              className="text-xs px-2 py-0.5 rounded-md bg-[#F5F5F7] text-[#515154] max-md:hidden"
            >
              {tag.name}
            </span>
          );
        })}
      </div>
    </div>
  );
});

export function ConversationListColumn({
  className,
  onSelectConversation,
}: {
  // className them tu trang cha (vd "hidden md:flex" khi mobile dang mo chat).
  className?: string;
  // Goi khi nguoi dung bam vao 1 hoi thoai (trang cha dung de mo khung chat
  // full man hinh tren mobile). Khong thay doi logic chon hoi thoai.
  onSelectConversation?: () => void;
}) {
  const { conversations, selectedConversationId, selectConversation, toggleConversationReadStatus, markAllConversationsAsRead, searchQuery, setSearchQuery, searchResults, searchResultsQuery, isSearchingConversations, searchConversationsRemote, clearConversationSearch, filterType, setFilterType, filterKind, setFilterKind, filterTagId, setFilterTagId, selectedChannelId, setSelectedChannelId, channels, fetchChannels, tags, isSyncingFacebook, facebookConnectedPage, fetchRealFacebookConversations, syncRealFacebookNow, hasMoreConversations, isLoadingMoreConversations, loadMoreConversations } = useCrmStore(
    useShallow((s) => ({ conversations: s.conversations, selectedConversationId: s.selectedConversationId, selectConversation: s.selectConversation, toggleConversationReadStatus: s.toggleConversationReadStatus, markAllConversationsAsRead: s.markAllConversationsAsRead, searchQuery: s.searchQuery, setSearchQuery: s.setSearchQuery, searchResults: s.searchResults, searchResultsQuery: s.searchResultsQuery, isSearchingConversations: s.isSearchingConversations, searchConversationsRemote: s.searchConversationsRemote, clearConversationSearch: s.clearConversationSearch, filterType: s.filterType, setFilterType: s.setFilterType, filterKind: s.filterKind, setFilterKind: s.setFilterKind, filterTagId: s.filterTagId, setFilterTagId: s.setFilterTagId, selectedChannelId: s.selectedChannelId, setSelectedChannelId: s.setSelectedChannelId, channels: s.channels, fetchChannels: s.fetchChannels, tags: s.tags, isSyncingFacebook: s.isSyncingFacebook, facebookConnectedPage: s.facebookConnectedPage, fetchRealFacebookConversations: s.fetchRealFacebookConversations, syncRealFacebookNow: s.syncRealFacebookNow, hasMoreConversations: s.hasMoreConversations, isLoadingMoreConversations: s.isLoadingMoreConversations, loadMoreConversations: s.loadMoreConversations }))
  );

  const [syncAlert, setSyncAlert] = useState<string | null>(null);
  const [displayCount, setDisplayCount] = useState(35);

  // --- Mobile kieu Pancake (chi anh huong duoi md:) ---
  const router = useRouter();
  // An/hien hang loc 1 hang tren mobile (mac dinh an cho giong mau Pancake).
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  // Mat do hang: thoai mai / gon — doi that bang CSS, luu localStorage.
  const [density, setDensity] = useState<"comfortable" | "compact">(() => {
    if (typeof window === "undefined") return "comfortable";
    try {
      return window.localStorage.getItem("omnicrm-conv-density") === "compact"
        ? "compact"
        : "comfortable";
    } catch {
      return "comfortable";
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem("omnicrm-conv-density", density);
    } catch {}
  }, [density]);
  // Dropdown doi Trang o header mobile (dung dung logic chon Trang hien co:
  // channels + selectedChannelId + setSelectedChannelId nhu ChannelSelect).
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const pageMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pageMenuOpen) return;
    const handler = (e: MouseEvent) => {
      if (pageMenuRef.current && !pageMenuRef.current.contains(e.target as Node)) {
        setPageMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [pageMenuOpen]);
  const selectedChannel =
    selectedChannelId !== "ALL"
      ? channels.find((c) => c.id === selectedChannelId)
      : undefined;
  const pageName =
    selectedChannel?.name || facebookConnectedPage?.name || "Tất cả trang";
  const pageAvatar = selectedChannel?.avatar || facebookConnectedPage?.avatar || "";
  const hasActiveFilter =
    filterType !== "ALL" || filterKind !== "ALL" || !!filterTagId;

  useEffect(() => {
    fetchRealFacebookConversations();
    // Dam bao co danh sach Trang cho dropdown doi Trang o header mobile
    // (AppNavbar thuong da tai roi; goi lai la GET lanh, khong anh huong gi).
    fetchChannels();
    // Day tin tuc thi xuong trinh duyet bang SSE: webhook Meta ghi tin
    // vao Neon xong, server bao ngay qua kenh stream va giao dien tai
    // phan delta tuc thi — khong cho vong poll 10 giay nua. Chi doc
    // phan doi trong Neon, KHONG quet Graph/SPX/binh luan nen (van bi
    // khoa boi AUTO_SYNC_ENABLED o server).
    let source: EventSource | null = null;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;
    const refresh = () => {
      if (typeof document === "undefined" || !document.hidden) {
        fetchRealFacebookConversations({ isBackgroundPoll: true });
      }
    };
    try {
      source = new EventSource("/api/facebook/conversations/stream");
      source.addEventListener("change", refresh);
      source.onerror = () => {
        // EventSource tu ket noi lai; chi khi duong day hong han moi
        // dung poll thua 60 giay lam luoi an toan.
        if (!fallbackTimer) {
          fallbackTimer = setInterval(refresh, 60000);
        }
      };
      source.onopen = () => {
        if (fallbackTimer) {
          clearInterval(fallbackTimer);
          fallbackTimer = null;
        }
      };
    } catch {
      fallbackTimer = setInterval(refresh, 60000);
    }
    const onVisible = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      source?.close();
      if (fallbackTimer) clearInterval(fallbackTimer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [fetchRealFacebookConversations, fetchChannels]);

  // Reset giới hạn hiển thị khi thay đổi bộ lọc hoặc tìm kiếm
  useEffect(() => {
    setDisplayCount(35);
  }, [searchQuery, filterType, filterKind, filterTagId, selectedChannelId]);

  // Tim kiem tren server khi go chu (debounce 500ms): tim ca hoi thoai
  // chua tai (vd don ngay 04-05/12 nam sau top 100) va hoi thoai binh
  // luan theo SDT trong tin nhan. Xoa chu thi tro ve danh sach thuong.
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
      clearConversationSearch();
      return;
    }
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      void searchConversationsRemote(q);
    }, 500);
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, [searchQuery, searchConversationsRemote, clearConversationSearch]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    if (target.scrollTop + target.clientHeight >= target.scrollHeight - 300) {
      if (displayCount < filteredConversations.length) {
        setDisplayCount((prev) => Math.min(prev + 35, filteredConversations.length));
      } else if (!searchQuery.trim() && hasMoreConversations && !isLoadingMoreConversations) {
        // Da hien het so da tai -> tai them hoi thoai cu hon tu server.
        loadMoreConversations();
      }
    }
  };

  const handleSyncMeta = async () => {
    const res = await syncRealFacebookNow();
    if (res.success) {
      const spxText = res.spxSkipped
        ? "; SPX đang cập nhật ở lượt khác"
        : typeof res.spxRefreshed === "number"
          ? `; SPX cập nhật ${res.spxRefreshed} đơn${res.spxFailed ? `, ${res.spxFailed} đơn lỗi` : ""}`
          : "";
      const commentText =
        typeof res.commentCount === "number"
          ? `; ${res.commentCount} bình luận mới${res.newAdComments ? ` (${res.newAdComments} từ quảng cáo)` : ""}${res.adPosts ? `, ${res.adPosts} bài quảng cáo` : ""}`
          : "";
      const adsText = res.adsWarning ? ` ⚠ ${res.adsWarning}` : "";
      const syncText = res.syncWarning ? ` ⚠ ${res.syncWarning}` : "";
      setSyncAlert(
        `Đã đồng bộ ${res.count ?? 0} cuộc trò chuyện${commentText}${spxText}${adsText}${syncText}`
      );
      setTimeout(() => setSyncAlert(null), res.adsWarning || res.syncWarning ? 10000 : 3000);
    } else {
      setSyncAlert(res.error || "Không thể đồng bộ");
      setTimeout(() => setSyncAlert(null), 4000);
    }
  };

  const filteredConversations = useMemo(() => {
    // Tim kiem tren server: khi o tim co chu va ket qua server da ve
    // cho dung chu do thi dung ket qua server (tim ca hoi thoai chua
    // tai); chua ve thi dung loc client nhu cu de khong trong danh sach.
    const q = searchQuery.trim();
    const useRemote = q !== "" && searchResultsQuery === q;
    const base = useRemote ? searchResults : conversations;
    const list = base.filter((conv) => {
      if (selectedChannelId !== "ALL" && conv.channelId !== selectedChannelId) {
        return false;
      }
      if (filterType === "UNREAD" && conv.unreadCount === 0) return false;
      if (filterType === "HAS_PHONE" && !conv.hasPhone) return false;
      // Loc theo loai: Tin nhan (Messenger) / Binh luan (tren bai viet).
      if (filterKind === "MESSAGE" && conv.kind === "comment") return false;
      if (filterKind === "COMMENT" && conv.kind !== "comment") return false;
      if (
        filterKind === "AD" &&
        conv.sourceKind !== "ad_comment" &&
        conv.sourceKind !== "dark_post_comment"
      )
        return false;
      if (filterTagId && !conv.tagIds.includes(filterTagId)) return false;

      // Ket qua server da khop chuoi tim roi nen khong loc lai bang chu;
      // chi loc client khi chua co ket qua server.
      if (!useRemote && q) {
        const ql = q.toLowerCase();
        const matchName = conv.customerName.toLowerCase().includes(ql);
        const matchSnippet = conv.snippet.toLowerCase().includes(ql);
        const matchPhone = conv.customerPhone?.includes(ql);
        const matchAd = [...(conv.adInfo?.adNames || []), ...(conv.adInfo?.campaignNames || [])]
          .join(" ")
          .toLowerCase()
          .includes(ql);
        return matchName || matchSnippet || matchPhone || matchAd;
      }

      return true;
    });

    return list.sort((a, b) => {
      // Sap theo gio tin cuoi (lastMessageAt), KHONG theo updatedAt:
      // updatedAt (@updatedAt) bi day len moi lan dong bo/ghi ke ca khi
      // khong co tin moi (vd tin cuoi 22:53 hom qua nhung updatedAt 08:09
      // hom nay sau lan Dong bo) lam thu tu + gio hien thi sai.
      const timeA = a.lastMessageAt
        ? new Date(a.lastMessageAt).getTime()
        : a.updatedAt
          ? new Date(a.updatedAt).getTime()
          : 0;
      const timeB = b.lastMessageAt
        ? new Date(b.lastMessageAt).getTime()
        : b.updatedAt
          ? new Date(b.updatedAt).getTime()
          : 0;
      return timeB - timeA;
    });
  }, [conversations, searchResults, searchResultsQuery, selectedChannelId, filterType, filterKind, filterTagId, searchQuery]);

  const tagMap = useMemo(() => {
    const map = new Map<string, Tag>();
    tags.forEach((t) => map.set(t.id, t));
    return map;
  }, [tags]);

  const handleSelectRow = useCallback(
    (id: string) => {
      selectConversation(id);
      onSelectConversation?.();
    },
    [selectConversation, onSelectConversation]
  );
  const totalUnreadCount = useMemo(() => {
    return conversations.filter((c) => (c.unreadCount || 0) > 0).length;
  }, [conversations]);

  // Hang loc 1 hang dung chung cho desktop (luon hien) va mobile kieu Pancake
  // (chi hien khi bam icon loc). Logic loc khong doi.
  const filterPills = (
    <div className="space-y-1.5">
      <div className="flex items-center space-x-0.5 overflow-x-auto pb-0.5 scrollbar-none">
        <button
          onClick={() => { setFilterType("ALL"); setFilterKind("ALL"); }}
          className={`px-1.5 py-1.5 rounded-lg whitespace-nowrap shrink-0 active:scale-[0.98] transition-all duration-200 cursor-pointer tabular-nums text-[11px] border ${
            filterType === "ALL" && filterKind === "ALL"
              ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
              : "text-[#515154] hover:bg-[#F5F5F7] font-medium border-transparent"
          }`}
        >
          Tất cả
        </button>

        <button
          onClick={() => setFilterType("UNREAD")}
          className={`px-1.5 py-1.5 rounded-lg whitespace-nowrap shrink-0 active:scale-[0.98] transition-all duration-200 cursor-pointer flex items-center space-x-1 text-[11px] border ${
            filterType === "UNREAD"
              ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
              : "text-[#515154] hover:bg-[#F5F5F7] font-medium border-transparent"
          }`}
        >
          <span>Chưa đọc</span>
        </button>

        <button
          onClick={() => setFilterType("HAS_PHONE")}
          className={`px-1.5 py-1.5 rounded-lg whitespace-nowrap shrink-0 active:scale-[0.98] transition-all duration-200 cursor-pointer text-[11px] border ${
            filterType === "HAS_PHONE"
              ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
              : "text-[#515154] hover:bg-[#F5F5F7] font-medium border-transparent"
          }`}
        >
          Có SĐT
        </button>

        <button
          onClick={() => setFilterKind("MESSAGE")}
          className={`px-1.5 py-1.5 rounded-lg whitespace-nowrap shrink-0 active:scale-[0.98] transition-all duration-200 cursor-pointer text-[11px] border ${
            filterKind === "MESSAGE"
              ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
              : "text-[#515154] hover:bg-[#F5F5F7] font-medium border-transparent"
          }`}
        >
          Tin nhắn
        </button>

        <button
          onClick={() => setFilterKind("COMMENT")}
          className={`px-1.5 py-1.5 rounded-lg whitespace-nowrap shrink-0 active:scale-[0.98] transition-all duration-200 cursor-pointer flex items-center space-x-1 text-[11px] border ${
            filterKind === "COMMENT"
              ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
              : "text-[#515154] hover:bg-[#F5F5F7] font-medium border-transparent"
          }`}
        >
          <MessageSquare className="w-3 h-3" />
          <span>Bình luận</span>
        </button>

        <button
          onClick={() => setFilterKind("AD")}
          className={`px-1.5 py-1.5 rounded-lg whitespace-nowrap shrink-0 active:scale-[0.98] transition-all duration-200 cursor-pointer flex items-center space-x-1 text-[11px] border ${
            filterKind === "AD"
              ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
              : "text-[#515154] hover:bg-[#F5F5F7] font-medium border-transparent"
          }`}
        >
          <Megaphone className="w-3 h-3" />
          <span>Quảng cáo</span>
        </button>
      </div>

      {totalUnreadCount > 0 && (
        <div className="flex items-center justify-end text-xs text-[#6E6E73] px-0.5">
          <button
            onClick={() => markAllConversationsAsRead(selectedChannelId)}
            className="text-[#424245] hover:text-[#1D1D1F] hover:underline active:scale-[0.98] transition-all flex items-center space-x-1 cursor-pointer font-medium"
            title="Đánh dấu tất cả là đã đọc"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>Đã đọc tất cả</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div
      className={`w-full md:w-[28%] md:min-w-[280px] md:max-w-[340px] h-full bg-white border-r border-[#D2D2D7] flex flex-col select-none ${
        className || ""
      }`}
    >
      {/* Top Header & Page Sync — DESKTOP ONLY (mobile dung header Pancake ben duoi) */}
      <div className="h-12 px-3 border-b border-[#D2D2D7] hidden md:flex items-center justify-between bg-white">
        <div>
          <h2 className="text-[13px] font-medium text-[#1D1D1F] tracking-tight">Hộp thư</h2>
          <div className="flex items-center space-x-1.5 mt-0.5">
            <span
              className={`w-2 h-2 rounded-full ${
                facebookConnectedPage ? "bg-emerald-500 ring-2 ring-emerald-100" : "bg-zinc-400"
              }`}
            />
            <span className="text-[11px] text-[#6E6E73] truncate max-w-[170px]">
              {facebookConnectedPage ? facebookConnectedPage.name : "Chưa kết nối Fanpage"}
            </span>
          </div>
        </div>

        {facebookConnectedPage ? (
          <div className="flex items-center gap-1.5">
            <button
              onClick={handleSyncMeta}
            disabled={isSyncingFacebook}
            className="flex items-center space-x-1.5 h-8 px-3 rounded-full border border-[#D2D2D7] bg-white hover:bg-white active:scale-[0.98] text-[#424245] font-medium text-xs transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingFacebook ? "animate-spin text-[#424245]" : "text-[#515154]"}`} />
            <span>{isSyncingFacebook ? "Đang tải..." : "Đồng bộ"}</span>
            </button>
          </div>
        ) : (
          <Link
            href="/settings"
            className="text-[#424245] hover:text-[#1D1D1F] font-medium text-xs active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          >
            Kết nối
          </Link>
        )}
      </div>

      {/* ===== MOBILE kieu Pancake (chi hien duoi md:) =====
          Header: nut back + logo tron cua Trang + ten Trang (dam, lon),
          bam vao ten/logo mo dropdown doi Trang (dung logic chon Trang
          hien co). Hang tim kiem: icon loc + o "Tim kiem" + icon doi
          mat do hang. Hang loc 1 hang chi hien khi bam icon loc. */}
      <div className="md:hidden border-b border-[#D2D2D7] bg-white shrink-0">
        <div className="flex items-center gap-1 pl-1 pr-2 pt-2 pb-1">
          <button
            type="button"
            onClick={() => router.back()}
            aria-label="Quay lại"
            title="Quay lại"
            className="w-10 h-10 shrink-0 flex items-center justify-center text-[#1D1D1F] active:scale-95 cursor-pointer"
          >
            <ChevronLeft className="w-7 h-7" />
          </button>
          <div ref={pageMenuRef} className="relative min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setPageMenuOpen((v) => !v)}
              className="flex items-center gap-2.5 min-w-0 max-w-full active:scale-[0.98] cursor-pointer"
              aria-haspopup="listbox"
              aria-expanded={pageMenuOpen}
            >
              {pageAvatar ? (
                <img
                  src={pageAvatar}
                  alt=""
                  className="w-11 h-11 rounded-full object-cover shrink-0 ring-1 ring-black/5"
                />
              ) : (
                <span className="w-11 h-11 rounded-full bg-[#0071E3] text-white font-bold text-base flex items-center justify-center shrink-0">
                  {pageName.charAt(0).toUpperCase()}
                </span>
              )}
              <span className="text-[17px] leading-tight font-bold text-[#1D1D1F] truncate">
                {pageName}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[#86868B] shrink-0 transition-transform ${pageMenuOpen ? "rotate-180" : ""}`}
              />
            </button>
            {pageMenuOpen && (
              <div className="absolute left-0 top-full mt-2 w-72 max-w-[80vw] bg-white rounded-[14px] shadow-lg ring-1 ring-black/5 p-1.5 z-50">
                <button
                  type="button"
                  onClick={() => { setSelectedChannelId("ALL"); setPageMenuOpen(false); }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-[10px] text-[13px] cursor-pointer transition-colors ${
                    selectedChannelId === "ALL" ? "bg-[#F5F5F7] text-[#1D1D1F] font-medium" : "text-[#424245] hover:bg-[#F5F5F7]"
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Globe className="w-5 h-5 text-[#6E6E73] shrink-0" />
                    <span className="truncate">Tất cả trang</span>
                  </span>
                  {selectedChannelId === "ALL" && <Check className="w-4 h-4 text-[#0071E3] shrink-0" />}
                </button>
                {channels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => { setSelectedChannelId(ch.id); setPageMenuOpen(false); }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-[10px] text-[13px] cursor-pointer transition-colors ${
                      selectedChannelId === ch.id ? "bg-[#F5F5F7] text-[#1D1D1F] font-medium" : "text-[#424245] hover:bg-[#F5F5F7]"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {ch.avatar ? (
                        <img src={ch.avatar} alt="" className="w-5 h-5 rounded-full object-cover shrink-0" />
                      ) : (
                        <span className="w-5 h-5 rounded-full bg-[#F5F5F7] text-[#6E6E73] text-[10px] font-bold flex items-center justify-center shrink-0">
                          {ch.name.charAt(0).toUpperCase()}
                        </span>
                      )}
                      <span className="truncate">{ch.name}</span>
                    </span>
                    {selectedChannelId === ch.id && <Check className="w-4 h-4 text-[#0071E3] shrink-0" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Hang tim kiem kieu Pancake */}
        <div className="flex items-center gap-2 px-3 pb-2">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((v) => !v)}
            aria-label="Bộ lọc hội thoại"
            aria-expanded={mobileFiltersOpen}
            title="Bộ lọc hội thoại"
            className={`relative w-10 h-10 shrink-0 rounded-xl flex items-center justify-center active:scale-95 cursor-pointer transition-colors ${
              mobileFiltersOpen ? "bg-[#E8F1FC] text-[#0071E3]" : "bg-[#F5F5F7] text-[#424245]"
            }`}
          >
            <SlidersHorizontal className="w-5 h-5" />
            {hasActiveFilter && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#0071E3] ring-2 ring-white" />
            )}
          </button>
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#86868B]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm kiếm"
              className="w-full h-10 pl-9 pr-8 text-sm bg-[#F5F5F7] rounded-xl focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-[#0071E3] text-[#1D1D1F] placeholder-zinc-400 border border-transparent focus:border-[#0071E3] transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-xs text-[#86868B] hover:text-[#515154] active:scale-[0.98]"
                title="Xóa tìm kiếm"
              >
                ×
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setDensity((d) => (d === "comfortable" ? "compact" : "comfortable"))}
            aria-label={density === "compact" ? "Đổi sang mật độ thoải mái" : "Đổi sang mật độ gọn"}
            title={density === "compact" ? "Mật độ gọn — bấm để đổi sang thoải mái" : "Mật độ thoải mái — bấm để đổi sang gọn"}
            className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center active:scale-95 cursor-pointer transition-colors ${
              density === "compact" ? "bg-[#E8F1FC] text-[#0071E3]" : "bg-[#F5F5F7] text-[#424245]"
            }`}
          >
            <Rows3 className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={handleSyncMeta}
            disabled={isSyncingFacebook}
            aria-label="Đồng bộ tin nhắn"
            title="Đồng bộ tin nhắn"
            className="w-10 h-10 shrink-0 rounded-xl flex items-center justify-center bg-[#F5F5F7] text-[#424245] active:scale-95 cursor-pointer transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-5 h-5 ${isSyncingFacebook ? "animate-spin" : ""}`} />
          </button>
        </div>

        {mobileFiltersOpen && <div className="px-2 pb-2">{filterPills}</div>}
      </div>

      {syncAlert && (
        <div className="px-3 py-1.5 bg-[#F5F5F7] text-[#515154] text-xs font-normal text-center">
          {syncAlert}
        </div>
      )}

      {/* Search — DESKTOP ONLY (mobile dung hang tim kiem Pancake ben duoi) */}
      <div className="p-2 border-b border-[#D2D2D7] space-y-2 bg-white hidden md:block">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#86868B]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm kiếm cuộc trò chuyện..."
            className="w-full h-8 pl-9 pr-8 text-xs bg-[#F5F5F7] rounded-lg focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-[#0071E3] text-[#1D1D1F] placeholder-zinc-400 border border-transparent focus:border-[#0071E3] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-xs text-[#86868B] hover:text-[#515154] active:scale-[0.98]"
              title="Xóa tìm kiếm"
            >
              ×
            </button>
          )}
        </div>

        {filterPills}
      </div>

      {/* Conversations List Scroll */}
      <div onScroll={handleScroll} className="flex-1 overflow-y-auto divide-y divide-[#E8E8ED]">
        {filteredConversations.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#6E6E73] space-y-2">
            <p className="font-medium text-[#1D1D1F]">Chưa có cuộc trò chuyện nào</p>
            <p className="text-xs text-[#86868B]">
              Kết nối Fanpage trong phần Cài đặt và bấm &quot;Đồng bộ&quot; để tải tin nhắn thật.
            </p>
            <div className="pt-2 flex items-center justify-center space-x-2">
              {facebookConnectedPage ? (
                <button
                  onClick={handleSyncMeta}
                  className="inline-flex items-center h-11 md:h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full text-sm font-medium cursor-pointer transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                >
                  Đồng bộ ngay
                </button>
              ) : (
                <Link
                  href="/pages"
                  className="inline-flex items-center h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full text-sm font-medium transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                >
                  Kết nối Fanpage
                </Link>
              )}
            </div>
          </div>
        ) : (
          <>
            {filteredConversations.slice(0, displayCount).map((conv) => (
              <ConversationRow
                key={conv.id}
                conv={conv}
                isSelected={conv.id === selectedConversationId}
                density={density}
                tagMap={tagMap}
                onSelect={handleSelectRow}
                onToggleRead={toggleConversationReadStatus}
              />
            ))}

          {displayCount < filteredConversations.length && (
            <div className="p-3 text-center text-xs text-[#86868B] bg-[#F5F5F7]/50">
              Đang hiển thị {displayCount} / {filteredConversations.length} cuộc hội thoại (cuộn xuống để xem thêm)
            </div>
          )}

          {isLoadingMoreConversations && (
            <div className="p-3 text-center text-xs text-[#86868B] bg-[#F5F5F7]/50">
              Đang tải thêm hội thoại...
            </div>
          )}
        </>
      )}
      </div>
    </div>
  );
}

