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
      className="absolute bottom-14 left-3 z-50 w-72 bg-white rounded-2xl shadow-xl border border-zinc-200 overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-150 select-none"
    >
      {/* Category Tabs */}
      <div className="flex items-center justify-between px-2 pt-2 pb-1 border-b border-zinc-100 bg-zinc-50/70">
        <div className="flex items-center space-x-1">
          {EMOJI_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const isActive = activeTab === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => setActiveTab(cat.id)}
                className={`p-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                  isActive
                    ? "bg-white text-blue-600 shadow-2xs font-semibold"
                    : "text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100"
                }`}
                title={cat.label}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}
        </div>

        <button
          onClick={onClose}
          className="p-1 text-zinc-400 hover:text-zinc-600 rounded-lg hover:bg-zinc-100 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Emoji Grid */}
      <div className="p-2.5 max-h-56 overflow-y-auto">
        <div className="text-[11px] font-semibold text-zinc-400 mb-1.5 px-1">
          {currentCategory.label}
        </div>
        <div className="grid grid-cols-8 gap-1">
          {currentCategory.emojis.map((emoji, idx) => (
            <button
              key={idx}
              onClick={() => onSelectEmoji(emoji)}
              className="w-8 h-8 flex items-center justify-center text-lg rounded-lg hover:bg-zinc-100 active:scale-125 transition-all cursor-pointer"
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
