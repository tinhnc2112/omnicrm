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
      <div className="flex-1 h-full flex items-center justify-center bg-zinc-50/50 text-zinc-400 text-xs">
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
    { label: "Xác nhận đơn", text: "Dạ em đã tạo đơn hàng thành công cho mình rồi ạ. Đơn sẽ được gửi đi trong ngày hôm nay nhé!" },
  ];

  const renderMessageContent = (content: string) => {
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
          className="inline-flex items-center space-x-1 mx-1 px-1.5 py-0.5 bg-zinc-200 hover:bg-zinc-300 text-zinc-900 rounded text-xs font-medium cursor-pointer transition-colors"
          title="Bấm để lấy SĐT vào đơn hàng"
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
      <div className="h-12 px-4 border-b border-zinc-200 flex items-center justify-between shrink-0 bg-white">
        <div className="flex items-center space-x-2.5 min-w-0">
          {activeCustomer.avatar ? (
            <img
              src={activeCustomer.avatar}
              alt={activeCustomer.name}
              className="w-7 h-7 rounded-full object-cover shrink-0 bg-zinc-200"
            />
          ) : (
            <div className="w-7 h-7 rounded-full bg-zinc-200 text-zinc-700 text-xs font-medium flex items-center justify-center shrink-0">
              {activeCustomer.name.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <h3 className="text-xs font-medium text-zinc-900 truncate">
              {activeCustomer.name}
            </h3>
            <span className="text-[10px] text-zinc-400 block truncate">
              {activeConv.channelName || "Facebook Messenger"}
            </span>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          {activeCustomer.phone && (
            <span className="text-xs text-zinc-600 font-medium px-2 py-0.5 bg-zinc-100 rounded">
              {activeCustomer.phone}
            </span>
          )}
          <button
            onClick={() => setActiveRightTab("ORDER")}
            className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 text-white rounded text-xs font-medium transition-colors cursor-pointer"
          >
            Tạo đơn POS
          </button>
        </div>
      </div>

      {/* 2. Messages List */}
      <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-zinc-50/40">
        {conversationMessages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-zinc-400">
            Chưa có tin nhắn trong hội thoại này
          </div>
        ) : (
          conversationMessages.map((msg) => {
            const isAgent = msg.senderType === "AGENT";
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isAgent ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[70%] rounded-lg px-3 py-2 text-xs leading-relaxed ${
                    isAgent
                      ? "bg-zinc-900 text-white"
                      : "bg-white text-zinc-900 border border-zinc-200/80 shadow-2xs"
                  }`}
                >
                  <div className="whitespace-pre-wrap break-words">
                    {renderMessageContent(msg.content)}
                  </div>
                </div>
                <span className="text-[10px] text-zinc-400 mt-1 px-1">
                  {msg.timestamp}
                </span>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* 3. Quick Tags & Quick Replies */}
      <div className="p-2 border-t border-zinc-200 bg-white space-y-1.5">
        {/* Quick Tags */}
        <div className="flex items-center space-x-1 overflow-x-auto text-xs pb-0.5">
          <span className="text-[11px] text-zinc-400 shrink-0 mr-1">Thẻ:</span>
          {tags.map((tag) => {
            const isActive = activeConv.tagIds?.includes(tag.id);
            return (
              <button
                key={tag.id}
                onClick={() => toggleTagOnConversation(activeConv.id, tag.id)}
                className={`px-2 py-0.5 rounded text-[11px] transition-colors cursor-pointer shrink-0 ${
                  isActive
                    ? "bg-zinc-900 text-white font-medium"
                    : "bg-zinc-100 hover:bg-zinc-200 text-zinc-700"
                }`}
              >
                {tag.name}
              </button>
            );
          })}
        </div>

        {/* Quick Replies */}
        <div className="flex items-center space-x-1.5 overflow-x-auto text-xs">
          <span className="text-[11px] text-zinc-400 shrink-0 mr-1">Mẫu:</span>
          {quickReplies.map((qr, idx) => (
            <button
              key={idx}
              onClick={() => setInputContent(qr.text)}
              className="text-[11px] px-2 py-0.5 bg-zinc-50 hover:bg-zinc-100 border border-zinc-200 rounded text-zinc-600 transition-colors shrink-0 cursor-pointer"
            >
              {qr.label}
            </button>
          ))}
        </div>
      </div>

      {/* 4. Chat Input */}
      <div className="p-2.5 border-t border-zinc-200 bg-white flex items-end space-x-2">
        <textarea
          rows={2}
          value={inputContent}
          onChange={(e) => setInputContent(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Nhập tin nhắn trả lời (Enter để gửi)..."
          className="flex-1 p-2 text-xs border border-zinc-200 rounded bg-zinc-50 focus:bg-white focus:outline-hidden focus:border-zinc-400 text-zinc-800 resize-none"
        />
        <button
          onClick={handleSend}
          disabled={!inputContent.trim()}
          className={`p-2 rounded text-xs font-medium flex items-center justify-center transition-colors cursor-pointer ${
            inputContent.trim()
              ? "bg-zinc-900 hover:bg-zinc-800 text-white"
              : "bg-zinc-100 text-zinc-400 cursor-not-allowed"
          }`}
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
