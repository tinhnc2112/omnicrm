"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  Send,
  Image as ImageIcon,
  Smile,
  Bot,
  ExternalLink,
  Sparkles,
  Phone,
  MapPin,
  Check,
  CheckCheck,
  Zap,
  Tag as TagIcon,
  ShoppingBag,
  ArrowRight,
  Volume2,
  VolumeX,
  Maximize2,
  X,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { VIETNAMESE_PHONE_REGEX } from "@/lib/vietnameseAddressParser";
import { CreateOrderDedicatedModal } from "@/components/modals/CreateOrderDedicatedModal";

export function ChatMiddleColumn() {
  const {
    conversations,
    selectedConversationId,
    messages,
    customers,
    tags,
    sendMessage,
    toggleTagOnConversation,
    toggleAiAgent,
    applyDetectedPhoneToCustomer,
    applyDetectedAddressToCustomer,
    setActiveRightTab,
  } = useCrmStore();

  const [inputContent, setInputContent] = useState("");
  const [isSoundOn, setIsSoundOn] = useState(true);
  const [isDedicatedPosOpen, setIsDedicatedPosOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const activeConv = conversations.find((c) => c.id === selectedConversationId);
  const activeCustomer = activeConv ? customers[activeConv.customerId] : null;
  const conversationMessages = activeConv ? messages[activeConv.id] || [] : [];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [conversationMessages.length, selectedConversationId]);

  if (!activeConv || !activeCustomer) {
    return (
      <div className="flex-1 h-full flex items-center justify-center bg-gray-50 text-gray-400 text-sm">
        Chọn một cuộc hội thoại để bắt đầu chat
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

  // Quick reply snippets
  const quickReplies = [
    { label: "Chào khách", text: "Dạ em chào chị ạ! Em có thể tư vấn sản phẩm nào cho mình hôm nay ạ?" },
    { label: "Báo giá bột hành", text: "Dạ Bột hành sấy lạnh nguyên chất 100g giá 45.000₫, hộp 200g giá 85.000₫ chị nha!" },
    { label: "Báo giá bột tỏi", text: "Dạ Bột tỏi cô đơn sấy giòn 100g giá 55.000₫, hộp 200g giá 100.000₫ ạ!" },
    { label: "Freeship 150k", text: "Dạ hóa đơn từ 150k trở lên bên em hỗ trợ Miễn phí giao hàng toàn quốc luôn chị nhé!" },
  ];

  // Helper to render message text with highlighted phone numbers
  const renderMessageContent = (content: string) => {
    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    const regex = new RegExp(VIETNAMESE_PHONE_REGEX);
    let match: RegExpExecArray | null;

    while ((match = regex.exec(content)) !== null) {
      const start = match.index;
      const end = start + match[0].length;

      // Text before match
      if (start > lastIndex) {
        parts.push(content.slice(lastIndex, start));
      }

      const phoneText = match[0];
      // Highlighted Phone Badge
      parts.push(
        <button
          key={`phone-${start}`}
          onClick={(e) => {
            e.stopPropagation();
            applyDetectedPhoneToCustomer(activeCustomer.id, phoneText.replace(/\s+/g, ""));
          }}
          title="Nhấn để áp dụng SĐT vào thông tin khách hàng"
          className="inline-flex items-center space-x-1 mx-1 px-1.5 py-0.5 rounded bg-amber-200/90 text-amber-950 font-bold border border-amber-400 hover:bg-amber-300 transition-colors cursor-pointer text-xs shadow-xs"
        >
          <Phone className="w-3 h-3 text-amber-800" />
          <span>{phoneText}</span>
          <span className="text-[9px] font-semibold bg-amber-600 text-white px-1 rounded-sm ml-0.5">
            + Điền Form
          </span>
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
    <>
      <div className="flex-1 h-full bg-[#f8fafc] flex flex-col border-r border-gray-200 overflow-hidden">
        {/* 1. Header: Customer info & Actions */}
        <div className="bg-white border-b border-gray-200 px-4 py-2.5 flex items-center justify-between shrink-0 shadow-2xs">
          {/* Customer Basic Info */}
          <div className="flex items-center space-x-3">
            <div className="relative">
              <img
                src={activeConv.customerAvatar}
                alt={activeConv.customerName}
                className="w-10 h-10 rounded-full object-cover ring-2 ring-blue-500/30"
              />
              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-500 rounded-full ring-2 ring-white"></span>
            </div>

            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-sm font-bold text-gray-900">{activeConv.customerName}</h2>
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.2 rounded ${
                    activeConv.platform === "FACEBOOK"
                      ? "bg-blue-50 text-blue-700 border border-blue-200"
                      : "bg-sky-50 text-sky-700 border border-sky-200"
                  }`}
                >
                  {activeConv.channelName}
                </span>
              </div>
              <p className="text-[11px] text-gray-500 flex items-center space-x-1.5 mt-0.5">
                <span>Phụ trách: <strong>{activeConv.assignedTo}</strong></span>
                <span>•</span>
                <span className="text-emerald-600 font-medium">Đang trực tuyến</span>
              </p>
            </div>
          </div>

          {/* Action Controls & AI Toggle */}
          <div className="flex items-center space-x-2">
            {/* Dedicated POS Modal Launcher */}
            <button
              onClick={() => setIsDedicatedPosOpen(true)}
              className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-300 rounded-lg text-xs font-bold flex items-center space-x-1 transition-colors"
              title="Mở Modal Lên Đơn Chi Tiết Poscake"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-blue-600" />
              <span className="hidden sm:inline">Lên đơn POS</span>
            </button>

            {/* Sound Toggle (Pancake feature) */}
            <button
              onClick={() => setIsSoundOn(!isSoundOn)}
              className={`p-1.5 rounded-lg border text-xs transition-colors ${
                isSoundOn
                  ? "bg-gray-100 text-gray-700 border-gray-200"
                  : "bg-rose-50 text-rose-600 border-rose-200"
              }`}
              title={isSoundOn ? "Đang bật chuông thông báo" : "Đã tắt chuông"}
            >
              {isSoundOn ? <Volume2 className="w-4 h-4 text-gray-600" /> : <VolumeX className="w-4 h-4" />}
            </button>

            {/* AI Auto-reply Toggle */}
            <button
              onClick={() => toggleAiAgent(activeConv.id)}
              className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-all ${
                activeConv.isAiActive
                  ? "bg-purple-50 text-purple-700 border-purple-300 shadow-xs"
                  : "bg-gray-100 text-gray-600 border-gray-200 hover:bg-gray-200/70"
              }`}
            >
              <Bot
                className={`w-3.5 h-3.5 ${
                  activeConv.isAiActive ? "text-purple-600 animate-pulse" : "text-gray-400"
                }`}
              />
              <span>AI Agent: {activeConv.isAiActive ? "BẬT" : "TẮT"}</span>
            </button>
          </div>
        </div>

        {/* 2. Ad / Post Context Banner (if applicable) */}
        {activeConv.adInfo && (
          <div className="bg-amber-50/70 border-b border-amber-200 px-4 py-1.5 flex items-center justify-between text-xs shrink-0">
            <div className="flex items-center space-x-2 overflow-hidden">
              <span className="bg-amber-600 text-white text-[10px] font-bold px-1.5 py-0.2 rounded shrink-0">
                Nguồn Quảng cáo
              </span>
              <span className="text-amber-900 font-medium truncate text-[11px]">
                {activeConv.adInfo.title}
              </span>
            </div>
            <a
              href={activeConv.adInfo.url}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] font-semibold text-blue-600 hover:underline flex items-center space-x-1 shrink-0 ml-2"
            >
              <span>Xem bài gốc</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}

        {/* 3. Messages Stream */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {conversationMessages.map((msg) => {
            const isCustomer = msg.senderType === "CUSTOMER";
            const isBot = msg.senderType === "BOT";

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isCustomer ? "items-start" : "items-end"}`}
              >
                {/* Sender Name & Timestamp */}
                <div className="flex items-center space-x-1 text-[10px] text-gray-400 mb-1 px-1">
                  <span>{msg.senderName}</span>
                  <span>•</span>
                  <span>{msg.timestamp}</span>
                  {isBot && (
                    <span className="bg-purple-100 text-purple-700 text-[9px] font-bold px-1 rounded ml-1">
                      AI Bot
                    </span>
                  )}
                </div>

                {/* Message Bubble - Matching Pancake style */}
                <div
                  className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-xs shadow-2xs leading-relaxed relative ${
                    isCustomer
                      ? "bg-white text-gray-800 border border-gray-200 rounded-tl-xs"
                      : isBot
                      ? "bg-purple-600 text-white rounded-tr-xs"
                      : "bg-[#0084FF] text-white rounded-tr-xs"
                  }`}
                >
                  {/* Text Content with highlighted phones */}
                  <div className="whitespace-pre-wrap">
                    {isCustomer ? renderMessageContent(msg.content) : msg.content}
                  </div>

                  {/* Smart Address Extractor Card */}
                  {msg.detectedAddress && (
                    <div className="mt-2.5 pt-2 border-t border-amber-200 bg-amber-50/90 -mx-2 -mb-1 px-2.5 py-2 rounded-xl text-gray-800">
                      <div className="flex items-center space-x-1.5 text-amber-800 font-bold text-[11px] mb-1">
                        <Sparkles className="w-3.5 h-3.5 text-amber-600 animate-spin" />
                        <span>Hệ thống tự động phát hiện & chuẩn hóa địa chỉ:</span>
                      </div>

                      <div className="text-[11px] text-gray-700 space-y-0.5 bg-white p-2 rounded-md border border-amber-200">
                        <p>
                          <span className="text-gray-400">Số nhà/đường:</span>{" "}
                          <strong className="text-gray-900">{msg.detectedAddress.parsed.detail}</strong>
                        </p>
                        <p>
                          <span className="text-gray-400">Phường/Xã:</span>{" "}
                          <strong>{msg.detectedAddress.parsed.ward}</strong>,{" "}
                          <span className="text-gray-400">Quận/Huyện:</span>{" "}
                          <strong>{msg.detectedAddress.parsed.district}</strong>,{" "}
                          <span className="text-gray-400">Tỉnh/TP:</span>{" "}
                          <strong>{msg.detectedAddress.parsed.province}</strong>
                        </p>
                      </div>

                      <button
                        onClick={() => {
                          if (msg.detectedAddress) {
                            applyDetectedAddressToCustomer(activeCustomer.id, {
                              ...msg.detectedAddress.parsed,
                              fullText: msg.detectedAddress.fullText,
                            });
                            setActiveRightTab("ORDER");
                          }
                        }}
                        className="mt-2 w-full py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white font-bold text-xs rounded-md shadow-xs flex items-center justify-center space-x-1.5 transition-all"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>Áp dụng vào Form Lên Đơn (Cột phải)</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={messagesEndRef} />
        </div>

        {/* 4. Quick Tags Bar */}
        <div className="bg-white border-t border-gray-200 px-3 py-1.5 flex items-center space-x-1.5 overflow-x-auto shrink-0 scrollbar-none">
          <span className="text-[11px] font-bold text-gray-500 flex items-center space-x-1 shrink-0 mr-1">
            <TagIcon className="w-3 h-3 text-gray-400" />
            <span>Thẻ nhanh:</span>
          </span>

          {tags.map((tag) => {
            const isActive = activeConv.tagIds.includes(tag.id);
            return (
              <button
                key={tag.id}
                onClick={() => toggleTagOnConversation(activeConv.id, tag.id)}
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center space-x-1 transition-all shrink-0 cursor-pointer ${
                  isActive
                    ? `${tag.bgColor} ${tag.textColor} ring-1 ring-inset ring-black/10 shadow-xs scale-102`
                    : "bg-gray-100 text-gray-500 hover:bg-gray-200/80"
                }`}
              >
                {isActive && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                <span>{tag.name}</span>
              </button>
            );
          })}
        </div>

        {/* 5. Quick Replies Bar */}
        <div className="bg-gray-50 border-t border-gray-200 px-3 py-1 flex items-center space-x-1.5 overflow-x-auto shrink-0 scrollbar-none">
          <span className="text-[10px] font-bold text-gray-400 flex items-center space-x-1 shrink-0">
            <Zap className="w-3 h-3 text-amber-500" />
            <span>Mẫu câu:</span>
          </span>
          {quickReplies.map((qr, idx) => (
            <button
              key={idx}
              onClick={() => setInputContent((prev) => (prev ? prev + " " + qr.text : qr.text))}
              className="text-[10px] bg-white border border-gray-200 hover:border-blue-400 hover:text-blue-600 text-gray-600 px-2 py-0.5 rounded-sm whitespace-nowrap transition-colors"
            >
              {qr.label}
            </button>
          ))}
        </div>

        {/* 6. Chat Input Area */}
        <div className="bg-white border-t border-gray-200 p-2.5 shrink-0">
          <div className="flex items-end space-x-2">
            <div className="flex items-center space-x-1 mb-1 text-gray-400">
              <button
                title="Gửi hình ảnh"
                onClick={() => alert("Chọn ảnh từ máy tính")}
                className="p-1.5 hover:text-blue-600 hover:bg-gray-100 rounded-md transition-colors"
              >
                <ImageIcon className="w-4 h-4" />
              </button>
              <button
                title="Chọn biểu tượng emoji"
                className="p-1.5 hover:text-amber-600 hover:bg-gray-100 rounded-md transition-colors"
              >
                <Smile className="w-4 h-4" />
              </button>
            </div>

            <textarea
              value={inputContent}
              onChange={(e) => setInputContent(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              placeholder="Nhập tin nhắn trả lời (nhấn Enter để gửi)..."
              className="flex-1 resize-none bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-xs focus:outline-hidden focus:bg-white focus:ring-1 focus:ring-blue-500 text-gray-800 placeholder-gray-400 min-h-[38px] max-h-[100px]"
            />

            <button
              onClick={handleSend}
              disabled={!inputContent.trim()}
              className={`p-2 rounded-lg font-semibold flex items-center justify-center transition-all ${
                inputContent.trim()
                  ? "bg-blue-600 text-white hover:bg-blue-700 shadow-xs cursor-pointer"
                  : "bg-gray-100 text-gray-400 cursor-not-allowed"
              }`}
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Dedicated POS Modal Launcher */}
      <CreateOrderDedicatedModal
        isOpen={isDedicatedPosOpen}
        onClose={() => setIsDedicatedPosOpen(false)}
      />
    </>
  );
}
