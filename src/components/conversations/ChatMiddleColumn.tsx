"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  Send,
  Phone,
  ExternalLink,
  Mail,
  CheckCheck,
  Smile,
  Paperclip,
  Image as ImageIcon,
  X,
  ThumbsUp,
  FileText,
  Loader2,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { VIETNAMESE_PHONE_REGEX } from "@/lib/vietnameseAddressParser";
import { CustomerAvatar } from "./CustomerAvatar";
import { getFacebookProfileOrSearchUrl, isPureNumericPsid } from "@/lib/facebookUrlHelper";
import { MessageAttachment } from "@/types";
import { EmojiPickerPopover } from "./EmojiPickerPopover";

export function ChatMiddleColumn() {
  const {
    conversations,
    selectedConversationId,
    messages,
    customers,
    tags,
    sendMessage,
    toggleTagOnConversation,
    toggleConversationReadStatus,
    applyDetectedPhoneToCustomer,
    setActiveRightTab,
  } = useCrmStore();

  const [inputContent, setInputContent] = useState("");
  const [isEmojiOpen, setIsEmojiOpen] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<MessageAttachment[]>([]);
  const [isUploading, setIsUploading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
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

  const uploadFiles = async (files: FileList | File[]) => {
    if (!files || files.length === 0) return;
    setIsUploading(true);
    try {
      const formData = new FormData();
      for (let i = 0; i < files.length; i++) {
        formData.append("files", files[i]);
      }

      const res = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.files)) {
        setPendingAttachments((prev) => [...prev, ...data.files]);
      }
    } catch (err) {
      console.error("Lỗi tải tệp lên:", err);
    } finally {
      setIsUploading(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (e.clipboardData.files && e.clipboardData.files.length > 0) {
      e.preventDefault();
      uploadFiles(e.clipboardData.files);
    }
  };

  const handleSelectEmoji = (emoji: string) => {
    if (!textareaRef.current) {
      setInputContent((prev) => prev + emoji);
      return;
    }
    const start = textareaRef.current.selectionStart || 0;
    const end = textareaRef.current.selectionEnd || 0;
    const updated = inputContent.slice(0, start) + emoji + inputContent.slice(end);
    setInputContent(updated);
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.selectionStart = textareaRef.current.selectionEnd = start + emoji.length;
      }
    }, 10);
  };

  const handleSend = () => {
    if (!inputContent.trim() && pendingAttachments.length === 0) return;
    sendMessage(activeConv.id, inputContent, pendingAttachments);
    setInputContent("");
    setPendingAttachments([]);
    setIsEmojiOpen(false);
  };

  const handleSendThumbsUp = () => {
    sendMessage(activeConv.id, "👍");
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
            <h3 className="text-sm font-semibold text-zinc-900 truncate">
              {activeCustomer.name}
            </h3>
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

          <button
            onClick={() => toggleConversationReadStatus(activeConv.id, false)}
            className="px-2.5 py-1.5 text-xs text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 border border-zinc-200 rounded-lg flex items-center space-x-1.5 cursor-pointer transition-all active:scale-[0.98]"
            title="Đánh dấu cuộc trò chuyện này là Chưa đọc để theo dõi sau"
          >
            <Mail className="w-3.5 h-3.5 text-zinc-500" />
            <span>Đánh dấu chưa đọc</span>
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
                  {/* File / Hình ảnh / Sticker đính kèm */}
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className={`space-y-1.5 my-1 flex flex-col ${isAgent ? "items-end" : "items-start"}`}>
                      {msg.attachments.map((att, attIdx) => {
                        if (att.type === "STICKER") {
                          return (
                            <div key={attIdx} className="my-1">
                              <img
                                src={att.url}
                                alt="Sticker"
                                className="w-24 h-24 object-contain hover:scale-105 transition-transform select-none"
                                loading="lazy"
                              />
                            </div>
                          );
                        }

                        if (att.type === "IMAGE") {
                          return (
                            <a
                              key={attIdx}
                              href={att.url}
                              target="_blank"
                              rel="noreferrer"
                              className="block rounded-xl overflow-hidden border border-black/10 hover:opacity-95 transition-opacity max-w-[280px] shadow-2xs group/img"
                              title="Bấm để xem ảnh phóng to"
                            >
                              <img
                                src={att.url}
                                alt={att.name || "Hình ảnh"}
                                className="max-w-[280px] max-h-[300px] object-cover group-hover/img:scale-[1.02] transition-transform"
                                loading="lazy"
                              />
                            </a>
                          );
                        }

                        if (att.type === "VIDEO") {
                          return (
                            <video
                              key={attIdx}
                              src={att.url}
                              controls
                              className="max-w-[280px] rounded-xl border border-black/10 shadow-2xs"
                            />
                          );
                        }

                        return (
                          <a
                            key={attIdx}
                            href={att.url}
                            target="_blank"
                            rel="noreferrer"
                            download={att.name}
                            className={`flex items-center space-x-2.5 p-2.5 rounded-xl border transition-colors max-w-[280px] shadow-2xs ${
                              isAgent
                                ? "bg-blue-700/80 border-blue-400/40 text-white hover:bg-blue-700"
                                : "bg-white border-zinc-200 text-zinc-900 hover:bg-zinc-50"
                            }`}
                          >
                            <FileText className="w-5 h-5 shrink-0 opacity-80" />
                            <div className="min-w-0 flex-1 truncate">
                              <div className="text-xs font-semibold truncate">{att.name || "Tệp đính kèm"}</div>
                              <div className="text-[10px] opacity-70">
                                {att.size ? `${(att.size / 1024).toFixed(1)} KB` : "Tải xuống"}
                              </div>
                            </div>
                          </a>
                        );
                      })}
                    </div>
                  )}

                  {/* Nội dung tin nhắn văn bản */}
                  {(!msg.attachments ||
                    msg.attachments.length === 0 ||
                    (msg.content !== "[Hình ảnh]" &&
                      msg.content !== "[Nhãn dán]" &&
                      msg.content !== "[Tệp đính kèm]" &&
                      msg.content !== "(Tệp hoặc hình ảnh đính kèm)" &&
                      msg.content !== "Tin nhắn Facebook")) &&
                    msg.content && (
                      <div
                        className={`px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                          isAgent
                            ? "bg-blue-600 text-white rounded-2xl rounded-br-xs font-normal"
                            : "bg-zinc-100 text-zinc-900 rounded-2xl rounded-bl-xs font-normal"
                        }`}
                      >
                        {renderMessageContent(msg.content, isAgent)}
                      </div>
                    )}

                  <div className="flex items-center space-x-1 mt-1 px-1 text-xs text-zinc-400 tabular-nums">
                    <span>{msg.timestamp}</span>
                    {isAgent && (
                      <span className="inline-flex items-center text-blue-500 font-medium" title="Đã chuyển đến khách hàng">
                        <CheckCheck className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>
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

      {/* Staged attachments preview bar */}
      {pendingAttachments.length > 0 && (
        <div className="px-4 py-2 border-t border-zinc-100 bg-zinc-50 flex items-center space-x-2 overflow-x-auto">
          {pendingAttachments.map((att, idx) => (
            <div
              key={idx}
              className="relative group shrink-0 w-16 h-16 rounded-xl overflow-hidden border border-zinc-200 bg-white flex items-center justify-center shadow-2xs"
            >
              {att.type === "IMAGE" || att.type === "STICKER" ? (
                <img src={att.url} alt={att.name || "Upload"} className="w-full h-full object-cover" />
              ) : (
                <div className="p-1 text-center">
                  <FileText className="w-5 h-5 text-zinc-400 mx-auto" />
                  <div className="text-[9px] truncate max-w-[50px] text-zinc-500 mt-0.5">{att.name}</div>
                </div>
              )}
              <button
                type="button"
                onClick={() => setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))}
                className="absolute top-1 right-1 bg-zinc-800/80 hover:bg-rose-600 text-white rounded-full p-0.5 transition-colors cursor-pointer shadow-xs"
                title="Xóa tệp này"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}

          {isUploading && (
            <div className="w-16 h-16 rounded-xl border border-dashed border-zinc-300 flex items-center justify-center text-zinc-400 bg-white">
              <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
            </div>
          )}
        </div>
      )}

      {/* 6. Messenger Input Bar */}
      <div className="relative p-3 border-t border-zinc-200 bg-white">
        {/* Emoji Popover */}
        <EmojiPickerPopover
          isOpen={isEmojiOpen}
          onClose={() => setIsEmojiOpen(false)}
          onSelectEmoji={handleSelectEmoji}
        />

        {/* Hidden File Inputs */}
        <input
          type="file"
          ref={fileInputRef}
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) uploadFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          type="file"
          ref={imageInputRef}
          multiple
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) uploadFiles(e.target.files);
            e.target.value = "";
          }}
        />

        <div className="flex items-end space-x-1.5">
          {/* Action buttons (Ảnh, File, Emoji) */}
          <div className="flex items-center space-x-0.5 pb-1 text-zinc-500">
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              disabled={isUploading}
              className="p-2 hover:bg-zinc-100 hover:text-zinc-800 rounded-lg transition-colors cursor-pointer"
              title="Gửi hình ảnh"
            >
              <ImageIcon className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="p-2 hover:bg-zinc-100 hover:text-zinc-800 rounded-lg transition-colors cursor-pointer"
              title="Đính kèm tệp tin"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setIsEmojiOpen(!isEmojiOpen)}
              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                isEmojiOpen ? "bg-blue-50 text-blue-600 font-semibold" : "hover:bg-zinc-100 hover:text-zinc-800"
              }`}
              title="Chọn biểu tượng cảm xúc (Emoji)"
            >
              <Smile className="w-4 h-4" />
            </button>
          </div>

          {/* Input Textarea */}
          <textarea
            ref={textareaRef}
            rows={2}
            value={inputContent}
            onChange={(e) => setInputContent(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder="Nhập nội dung tin nhắn (Hỗ trợ dán ảnh Ctrl+V)..."
            className="flex-1 p-2.5 text-sm border border-zinc-200 rounded-xl bg-zinc-50 focus:bg-white focus:outline-hidden focus:border-zinc-400 text-zinc-900 placeholder-zinc-400 resize-none leading-normal transition-all"
          />

          {/* Nút gửi tin nhắn HOẶC nút Like 👍 nhanh của Facebook Messenger */}
          {inputContent.trim() || pendingAttachments.length > 0 ? (
            <button
              onClick={handleSend}
              className="p-2.5 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] text-white rounded-xl flex items-center justify-center transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer shrink-0 shadow-xs mb-0.5"
              title="Gửi tin nhắn (Enter)"
            >
              <Send className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSendThumbsUp}
              className="p-2 text-blue-600 hover:bg-blue-50 active:scale-125 rounded-xl flex items-center justify-center transition-all cursor-pointer shrink-0 mb-0.5"
              title="Gửi nhanh biểu tượng thích 👍"
            >
              <ThumbsUp className="w-5 h-5 fill-blue-600 text-blue-600" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
