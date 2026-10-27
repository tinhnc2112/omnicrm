"use client";

import React, { useState, useRef, useEffect } from "react";
import { Send, Phone, ExternalLink } from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { VIETNAMESE_PHONE_REGEX } from "@/lib/vietnameseAddressParser";
import { CustomerAvatar } from "./CustomerAvatar";
import { getFacebookProfileOrSearchUrl, isPureNumericPsid } from "@/lib/facebookUrlHelper";

export function ChatMiddleColumn() {
  const {
    conversations,
    selectedConversationId,
    messages,
    customers,
    tags,
    sendMessage,
    toggleTagOnConversation,
    applyDetectedPhoneToCustomer,
    setActiveRightTab,
    resolveCustomerFacebookProfile,
  } = useCrmStore();

  const [inputContent, setInputContent] = useState("");
  const [isResolvingProfile, setIsResolvingProfile] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const activeConv =
    conversations.find((c) => c.id === selectedConversationId) || conversations[0];
  const activeCustomer = activeConv
    ? customers[activeConv.customerId] || {
        id: activeConv.customerId,
        name: activeConv.customerName || "Khách Hàng Facebook",
        phone: activeConv.customerPhone || "",
        carrier: "Khác" as const,
        avatar: activeConv.customerAvatar || "",
        fbProfileUrl: activeConv.customerFbProfileUrl,
        province: "",
        district: "",
        ward: "",
        detailAddress: "",
        fullAddress: "",
        totalOrders: 0,
        totalSpent: 0,
        returnRate: 0,
        isBlacklisted: false,
      }
    : null;
  const conversationMessages = activeConv ? messages[activeConv.id] || [] : [];

  const profileSearchUrl = getFacebookProfileOrSearchUrl(
    activeCustomer?.fbProfileUrl || activeConv?.customerFbProfileUrl,
    activeCustomer?.name
  );

  const handleOpenProfile = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (!activeCustomer) return;

    if (
      activeCustomer.fbProfileUrl &&
      !activeCustomer.fbProfileUrl.includes("search/people") &&
      !isPureNumericPsid(activeCustomer.fbProfileUrl)
    ) {
      window.open(activeCustomer.fbProfileUrl, "_blank", "noopener,noreferrer");
      return;
    }

    const newTab = window.open("about:blank", "_blank");
    setIsResolvingProfile(true);

    try {
      const threadMatch = activeConv?.customerFbThreadUrl?.match(/\/inbox\/(\d+)/);
      const threadId = threadMatch ? threadMatch[1] : undefined;
      const pageId = activeConv?.channelId ? activeConv.channelId.replace(/^fb_/, "") : undefined;

      const resolvedUrl = await resolveCustomerFacebookProfile({
        customerId: activeCustomer.id,
        pageId,
        threadId,
        customerPsid: activeCustomer.fbUserPsid,
        customerName: activeCustomer.name,
      });

      if (newTab) {
        newTab.location.href = resolvedUrl;
      } else {
        window.open(resolvedUrl, "_blank", "noopener,noreferrer");
      }
    } catch {
      if (newTab) newTab.location.href = profileSearchUrl;
      else window.open(profileSearchUrl, "_blank", "noopener,noreferrer");
    } finally {
      setIsResolvingProfile(false);
    }
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [conversationMessages.length, selectedConversationId]);

  if (!activeConv || !activeCustomer) {
    return (
      <div className="flex-1 h-full flex items-center justify-center bg-white text-zinc-400 text-xs">
        Chọn một cuộc hội thoại từ danh sách bên trái
      </div>
    );
  }

  const handleSend = () => {
    if (!inputContent.trim()) return;
    sendMessage(activeConv.id, inputContent);
    setInputContent("");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const quickReplies = [
    { label: "Chào khách", text: "Dạ em chào anh/chị ạ! Em có thể hỗ trợ thông tin gì cho mình hôm nay ạ?" },
    { label: "Hỏi địa chỉ", text: "Dạ anh/chị cho em xin số điện thoại và địa chỉ nhận hàng để bên em lên đơn cho mình nhé ạ!" },
    { label: "Báo ship", text: "Dạ đơn hàng này bên em hỗ trợ miễn phí giao hàng toàn quốc luôn anh/chị nha!" },
  ];

  const renderMessageContent = (content: string, isAgent: boolean) => {
    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    const regex = new RegExp(VIETNAMESE_PHONE_REGEX);
    let match: RegExpExecArray | null;

    while ((match = regex.exec(content)) !== null) {
      const start = match.index;
      const end = start + match[0].length;

      if (start > lastIndex) {
        parts.push(content.slice(lastIndex, start));
      }

      const phoneText = match[0];
      parts.push(
        <button
          key={`phone-${start}`}
          onClick={(e) => {
            e.stopPropagation();
            applyDetectedPhoneToCustomer(activeCustomer.id, phoneText);
            setActiveRightTab("ORDER");
          }}
          className={`inline-flex items-center space-x-1 mx-1 px-1.5 py-0.5 rounded text-xs font-semibold cursor-pointer transition-colors ${
            isAgent
              ? "bg-white/20 hover:bg-white/30 text-white underline"
              : "bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300"
          }`}
          title="Bấm để lấy SĐT điền vào đơn hàng"
        >
          <Phone className="w-2.5 h-2.5" />
          <span>{phoneText}</span>
        </button>
      );

      lastIndex = end;
    }

    if (lastIndex < content.length) {
      parts.push(content.slice(lastIndex));
    }

    return parts.length > 0 ? parts : content;
  };

  return (
    <div className="flex-1 h-full bg-white flex flex-col min-w-0 border-r border-zinc-200">
      {/* 1. Header */}
      <div className="h-14 px-4 border-b border-zinc-200 flex items-center justify-between shrink-0 bg-white">
        <div className="flex items-center space-x-3 min-w-0">
          <CustomerAvatar
            name={activeCustomer.name}
            avatar={activeCustomer.avatar}
            customerId={activeCustomer.id}
            fbProfileUrl={profileSearchUrl}
            channelId={activeConv.channelId}
            sizeClassName="w-9 h-9"
            iconSizeClassName="w-3 h-3"
            showBadge={true}
            clickable={true}
          />
          <div className="min-w-0 leading-tight">
            <div className="flex items-center space-x-1.5">
              <h3 className="text-sm font-semibold text-zinc-900 truncate">
                {activeCustomer.name}
              </h3>
              <button
                onClick={handleOpenProfile}
                title="Mở trực tiếp trang cá nhân Facebook của khách hàng"
                className="text-zinc-400 hover:text-blue-600 transition-colors p-0.5 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
            <span className="text-xs text-zinc-500 block truncate mt-0.5">
              Chỉ định cuộc trò chuyện này • {activeConv.channelName || "Facebook Messenger"}
            </span>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          {activeCustomer.phone && (
            <span className="text-xs text-zinc-700 font-medium px-2.5 py-1 bg-zinc-100 rounded-md tabular-nums border border-zinc-200/60">
              {activeCustomer.phone}
            </span>
          )}

          {/* Mở trang cá nhân Facebook */}
          <button
            onClick={handleOpenProfile}
            disabled={isResolvingProfile}
            title="Mở trực tiếp trang cá nhân Facebook của khách hàng"
            className="inline-flex items-center space-x-1 px-2.5 py-1.5 text-xs text-blue-600 hover:text-blue-700 bg-blue-50/80 hover:bg-blue-100/80 border border-blue-200/60 rounded-lg font-medium transition-colors cursor-pointer active:scale-[0.98]"
          >
            <ExternalLink className={`w-3 h-3 ${isResolvingProfile ? "animate-spin" : ""}`} />
            <span>{isResolvingProfile ? "Đang mở..." : "Trang cá nhân"}</span>
          </button>

          <button
            onClick={() => setActiveRightTab("ORDER")}
            className="px-3.5 py-1.5 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] text-white rounded-lg text-xs font-semibold transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer shadow-xs"
          >
            Tạo đơn POS
          </button>
        </div>
      </div>

      {/* 2. Context Tag */}
      <div className="px-4 py-2 bg-zinc-50 border-b border-zinc-200 flex items-center justify-between text-xs text-zinc-500">
        <div className="flex items-center space-x-2 truncate">
          <div className="w-2 h-2 rounded-full bg-blue-600 shrink-0"></div>
          <span className="font-medium text-zinc-800">Chat trong Messenger</span>
          <span className="truncate text-xs text-zinc-400">
            (Kết nối trực tiếp Meta Graph API v21.0)
          </span>
        </div>
      </div>

      {/* 3. Messages Stream */}
      <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-white">
        {conversationMessages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-zinc-400">
            Chưa có tin nhắn trong cuộc trò chuyện này
          </div>
        ) : (
          conversationMessages.map((msg) => {
            const isAgent = msg.senderType === "AGENT";
            return (
              <div
                key={msg.id}
                className={`flex items-end gap-2 ${isAgent ? "justify-end" : "justify-start"}`}
              >
                {!isAgent && (
                  <CustomerAvatar
                    name={activeCustomer.name}
                    avatar={activeCustomer.avatar}
                    fbProfileUrl={profileSearchUrl}
                    channelId={activeConv.channelId}
                    sizeClassName="w-7 h-7"
                    showBadge={false}
                    clickable={true}
                  />
                )}

                <div className={`flex flex-col ${isAgent ? "items-end" : "items-start"} max-w-[75%]`}>
                  <div
                    className={`px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                      isAgent
                        ? "bg-blue-600 text-white rounded-2xl rounded-br-xs font-normal"
                        : "bg-zinc-100 text-zinc-900 rounded-2xl rounded-bl-xs font-normal"
                    }`}
                  >
                    {renderMessageContent(msg.content, isAgent)}
                  </div>
                  <span className="text-xs text-zinc-400 mt-1 px-1 tabular-nums">
                    {msg.timestamp}
                  </span>
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* 4. Quick Tags Bar */}
      <div className="px-4 py-2 border-t border-zinc-200 bg-white flex items-center space-x-1.5 overflow-x-auto">
        <span className="text-xs font-medium text-zinc-500 shrink-0 mr-1">Thẻ:</span>
        {tags.map((tag) => {
          const isActive = activeConv.tagIds?.includes(tag.id);
          return (
            <button
              key={tag.id}
              onClick={() => toggleTagOnConversation(activeConv.id, tag.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer shrink-0 border ${
                isActive
                  ? "bg-zinc-900 text-white border-zinc-900"
                  : "bg-zinc-100 hover:bg-zinc-200/70 text-zinc-700 border-transparent"
              }`}
            >
              {tag.name}
            </button>
          );
        })}
      </div>

      {/* 5. Quick Replies Snippets */}
      <div className="px-4 py-2 bg-zinc-50 border-t border-zinc-200 flex items-center space-x-2 overflow-x-auto">
        <span className="text-xs text-zinc-500 shrink-0 font-medium">Mẫu:</span>
        {quickReplies.map((qr, idx) => (
          <button
            key={idx}
            onClick={() => setInputContent(qr.text)}
            className="text-xs px-2.5 py-1 bg-white hover:bg-zinc-100 border border-zinc-200 rounded-md text-zinc-800 active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] shrink-0 cursor-pointer"
          >
            {qr.label}
          </button>
        ))}
      </div>

      {/* 6. Messenger Input Bar */}
      <div className="p-3 border-t border-zinc-200 bg-white flex items-end space-x-2">
        <textarea
          rows={2}
          value={inputContent}
          onChange={(e) => setInputContent(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Nhập nội dung tin nhắn..."
          className="flex-1 p-2.5 text-sm border border-zinc-200 rounded-xl bg-zinc-50 focus:bg-white focus:outline-hidden focus:border-zinc-400 text-zinc-900 placeholder-zinc-400 resize-none leading-normal transition-all"
        />
        <button
          onClick={handleSend}
          disabled={!inputContent.trim()}
          className={`p-2.5 rounded-xl flex items-center justify-center active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer shrink-0 ${
            inputContent.trim()
              ? "bg-zinc-900 hover:bg-zinc-800 text-white shadow-xs"
              : "bg-zinc-100 text-zinc-400 cursor-not-allowed"
          }`}
          title="Gửi tin nhắn (Enter)"
        >
          <Send className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
