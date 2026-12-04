"use client";

import React, { useState, useRef, useEffect } from "react";
import { Smile, ThumbsUp, Heart, ShoppingBag, Sparkles, X } from "lucide-react";

interface EmojiPickerPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectEmoji: (emoji: string) => void;
}

const EMOJI_CATEGORIES = [
  {
    id: "frequent",
    label: "Phổ biến",
    icon: Sparkles,
    emojis: ["👍", "❤️", "😂", "😍", "😭", "🔥", "🙏", "🎉", "👏", "🥺", "✨", "💯", "🤣", "🥰", "😘", "😊", "👌", "💪", "💐", "💖"],
  },
  {
    id: "faces",
    label: "Mặt cười",
    icon: Smile,
    emojis: [
      "😀", "😃", "😄", "😁", "😆", "😅", "🤣", "😂", "🙂", "🙃", "😉", "😊", "😇", "🥰", "😍", "🤩",
      "😘", "😗", "😚", "😙", "😋", "😛", "😜", "🤪", "😝", "🤑", "🤗", "🤭", "🤫", "🤔", "🤐", "🤨",
      "😐", "😑", "😶", "😏", "😒", "🙄", "😬", "🤥", "😌", "😔", "😪", "🤤", "😴", "😷", "🤒", "🤕",
      "🤢", "🤮", "🤧", "🥵", "🥶", "🥴", "😵", "🤯", "🤠", "🥳", "😎", "🤓", "🧐", "😕", "😟", "🙁",
      "😮", "😯", "😲", "😳", "🥺", "😦", "😧", "😨", "😰", "😥", "😢", "😭", "😱", "😖", "😣", "😞",
    ],
  },
  {
    id: "hands",
    label: "Cử chỉ",
    icon: ThumbsUp,
    emojis: [
      "👍", "👎", "👏", "🙌", "🤝", "🤲", "🤜", "🤛", "✊", "👊", "🖐️", "✋", "🤚", "👋", "🤏", "👌",
      "✌️", "🤞", "🤟", "🤘", "🤙", "👈", "👉", "👆", "🖕", "👇", "☝️", "💅", "🤳", "💪", "🦾", "🙏",
    ],
  },
  {
    id: "hearts",
    label: "Trái tim",
    icon: Heart,
    emojis: [
      "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🤎", "💔", "❣️", "💕", "💞", "💓", "💗", "💖",
      "💘", "💝", "💟", "💌", "💋", "🥀", "🌹", "🌺", "🌸", "💐",
    ],
  },
  {
    id: "commerce",
    label: "Bán hàng",
    icon: ShoppingBag,
    emojis: [
      "📦", "🚚", "🚛", "🛒", "🛍️", "💰", "💵", "💸", "💳", "🏷️", "📞", "📱", "✉️", "🎁", "⭐", "🌟",
      "🔥", "💯", "💥", "⚡", "✨", "🎯", "🏷️", "📢", "📣", "🔔", "📍", "🏠", "🏢", "🛵",
    ],
  },
];

export function EmojiPickerPopover({ isOpen, onClose, onSelectEmoji }: EmojiPickerPopoverProps) {
  const [activeTab, setActiveTab] = useState("frequent");
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      // Bỏ qua nếu click vào nút kích hoạt (nút mở emoji)
      const target = e.target as HTMLElement;
      if (target.closest("[data-emoji-trigger]")) return;

      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    // Dùng setTimeout nhỏ để tránh bắt ngay sự kiện click mở ban đầu
    const timer = setTimeout(() => {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleKeyDown);
    }, 10);

    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentCategory = EMOJI_CATEGORIES.find((c) => c.id === activeTab) || EMOJI_CATEGORIES[0];

  return (
    <div
      ref={popoverRef}
      className="absolute bottom-14 left-3 z-50 w-72 bg-white rounded-[20px] shadow-lg border border-[#D2D2D7] overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-150 select-none"
    >
      {/* Category Tabs */}
      <div className="flex items-center justify-between px-2 pt-2 pb-1 border-b border-zinc-100 bg-[#F5F5F7]/70">
        <div className="flex items-center space-x-1">
          {EMOJI_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const isActive = activeTab === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => setActiveTab(cat.id)}
                className={`w-9 h-9 flex items-center justify-center rounded-lg text-xs transition-colors cursor-pointer border ${
                  isActive
                    ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
                    : "text-[#86868B] hover:text-[#424245] hover:bg-[#F5F5F7] border-transparent"
                }`}
                title={cat.label}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
        </div>

        <button
          onClick={onClose}
          className="w-9 h-9 flex items-center justify-center text-[#86868B] hover:text-[#515154] rounded-full hover:bg-[#F5F5F7] cursor-pointer"
          title="Đóng"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Emoji Grid */}
      <div className="p-2.5 max-h-56 overflow-y-auto">
        <div className="text-xs font-medium text-[#86868B] mb-1.5 px-1">
          {currentCategory.label}
        </div>
        <div className="grid grid-cols-8 gap-1">
          {currentCategory.emojis.map((emoji, idx) => (
            <button
              key={idx}
              onClick={() => onSelectEmoji(emoji)}
              className="w-8 h-8 flex items-center justify-center text-lg rounded-lg hover:bg-[#F5F5F7] active:scale-125 transition-all cursor-pointer"
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
