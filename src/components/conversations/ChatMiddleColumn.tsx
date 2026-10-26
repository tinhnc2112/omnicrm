"use client";

import React, { useState, useRef, useEffect } from "react";
import { Send, Phone } from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { VIETNAMESE_PHONE_REGEX } from "@/lib/vietnameseAddressParser";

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
  } = useCrmStore();

  const [inputContent, setInputContent] = useState("");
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
    <div className="flex-1 h-full bg-white flex flex-col min-w-0 border-r border-[#e4e6eb]">
      {/* 1. Meta Business Suite Header */}
      <div className="h-14 px-4 border-b border-[#e4e6eb] flex items-center justify-between shrink-0 bg-white">
        <div className="flex items-center space-x-3 min-w-0">
          {activeCustomer.avatar ? (
            <img
              src={activeCustomer.avatar}
              alt={activeCustomer.name}
              className="w-9 h-9 rounded-full object-cover shrink-0 bg-[#e4e6eb]"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-[#e4e6eb] text-[#050505] text-sm font-semibold flex items-center justify-center shrink-0">
              {activeCustomer.name.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 leading-tight">
            <h3 className="text-[14px] font-semibold text-[#050505] truncate">
              {activeCustomer.name}
            </h3>
            <span className="text-[11px] text-[#65676b] block truncate mt-0.5">
              Chỉ định cuộc trò chuyện này • {activeConv.channelName || "Facebook Messenger"}
            </span>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          {activeCustomer.phone && (
            <span className="text-xs text-[#050505] font-medium px-2 py-0.5 bg-[#f0f2f5] rounded-full">
              {activeCustomer.phone}
            </span>
          )}
          <button
            onClick={() => setActiveRightTab("ORDER")}
            className="px-3 py-1.5 bg-[#0084ff] hover:bg-[#0073e6] text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer shadow-xs"
          >
            Tạo đơn POS
          </button>
        </div>
      </div>

      {/* 2. Messenger Context Tag (như ảnh Meta Business Suite) */}
      <div className="px-4 py-2 bg-[#f0f2f5]/60 border-b border-[#e4e6eb] flex items-center justify-between text-xs text-[#65676b]">
        <div className="flex items-center space-x-2 truncate">
          <div className="w-4 h-4 rounded-full bg-[#0084ff] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
            ~
          </div>
          <span className="font-medium text-[#050505]">Chat trong Messenger</span>
          <span className="truncate text-[11px] text-[#65676b]">
            (Kết nối trực tiếp Meta Graph API v21.0)
          </span>
        </div>
      </div>

      {/* 3. Messages Stream (Facebook Messenger Bubble Styling) */}
      <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-white">
        {conversationMessages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-[#65676b]">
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
                  activeCustomer.avatar ? (
                    <img
                      src={activeCustomer.avatar}
                      alt=""
                      className="w-7 h-7 rounded-full object-cover shrink-0 bg-[#e4e6eb]"
                    />
                  ) : (
                    <div className="w-7 h-7 rounded-full bg-[#e4e6eb] text-[#050505] text-xs font-semibold flex items-center justify-center shrink-0">
                      {activeCustomer.name.charAt(0)}
                    </div>
                  )
                )}

                <div className={`flex flex-col ${isAgent ? "items-end" : "items-start"} max-w-[75%]`}>
                  <div
                    className={`px-4 py-2.5 text-[13px] leading-relaxed shadow-2xs whitespace-pre-wrap break-words ${
                      isAgent
                        ? "bg-[#0084ff] text-white rounded-2xl rounded-br-xs font-normal"
                        : "bg-[#f0f2f5] text-[#050505] rounded-2xl rounded-bl-xs font-normal"
                    }`}
                  >
                    {renderMessageContent(msg.content, isAgent)}
                  </div>
                  <span className="text-[10px] text-[#65676b] mt-1 px-1">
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
      <div className="px-4 py-2 border-t border-[#e4e6eb] bg-white flex items-center space-x-1.5 overflow-x-auto">
        <span className="text-[11px] font-semibold text-[#65676b] shrink-0 mr-1">Thẻ:</span>
        {tags.map((tag) => {
          const isActive = activeConv.tagIds?.includes(tag.id);
          return (
            <button
              key={tag.id}
              onClick={() => toggleTagOnConversation(activeConv.id, tag.id)}
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer shrink-0 border ${
                isActive
                  ? "bg-[#0084ff] text-white border-[#0084ff]"
                  : "bg-[#f0f2f5] hover:bg-[#e4e6eb] text-[#050505] border-transparent"
              }`}
            >
              {tag.name}
            </button>
          );
        })}
      </div>

      {/* 5. Quick Replies Snippets */}
      <div className="px-4 py-1.5 bg-[#fbfbfb] border-t border-[#e4e6eb] flex items-center space-x-2 overflow-x-auto">
        <span className="text-[11px] text-[#65676b] shrink-0 font-medium">Mẫu:</span>
        {quickReplies.map((qr, idx) => (
          <button
            key={idx}
            onClick={() => setInputContent(qr.text)}
            className="text-[11px] px-2.5 py-0.5 bg-white hover:bg-[#f0f2f5] border border-[#e4e6eb] rounded-full text-[#050505] transition-colors shrink-0 cursor-pointer"
          >
            {qr.label}
          </button>
        ))}
      </div>

      {/* 6. Facebook Messenger Input Bar */}
      <div className="p-3 border-t border-[#e4e6eb] bg-white flex items-end space-x-2">
        <textarea
          rows={2}
          value={inputContent}
          onChange={(e) => setInputContent(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Trả lời trong Messenger..."
          className="flex-1 p-2.5 text-[13px] border border-[#ced0d4] rounded-2xl bg-[#f0f2f5] focus:bg-white focus:outline-hidden focus:border-[#0084ff] text-[#050505] placeholder-[#65676b] resize-none leading-normal transition-all"
        />
        <button
          onClick={handleSend}
          disabled={!inputContent.trim()}
          className={`p-2.5 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
            inputContent.trim()
              ? "bg-[#0084ff] hover:bg-[#0073e6] text-white shadow-xs"
              : "bg-[#f0f2f5] text-[#bcc0c4] cursor-not-allowed"
          }`}
          title="Gửi tin nhắn (Enter)"
        >
          <Send className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
