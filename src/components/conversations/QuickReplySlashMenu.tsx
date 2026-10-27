"use client";

import React, { useEffect, useRef } from "react";
import { Zap, CornerDownLeft, Sparkles } from "lucide-react";
import { QuickReply } from "@/types";

interface QuickReplySlashMenuProps {
  isOpen: boolean;
  query: string;
  quickReplies: QuickReply[];
  selectedIndex: number;
  onSelect: (reply: QuickReply) => void;
  onClose: () => void;
}

export function QuickReplySlashMenu({
  isOpen,
  query,
  quickReplies,
  selectedIndex,
  onSelect,
  onClose,
}: QuickReplySlashMenuProps) {
  const listRef = useRef<HTMLDivElement>(null);

  // Filter items matching query
  const cleanQuery = query.toLowerCase().replace(/^\//, "").trim();
  const filtered = quickReplies.filter(
    (qr) =>
      !cleanQuery ||
      qr.shortcut.toLowerCase().includes(cleanQuery) ||
      qr.content.toLowerCase().includes(cleanQuery) ||
      qr.topic?.toLowerCase().includes(cleanQuery)
  );

  // Scroll active item into view
  useEffect(() => {
    if (!listRef.current) return;
    const activeEl = listRef.current.children[selectedIndex] as HTMLElement;
    if (activeEl) {
      activeEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [selectedIndex]);

  if (!isOpen || filtered.length === 0) return null;

  return (
    <div className="absolute bottom-16 left-3 right-3 z-50 bg-white rounded-2xl shadow-2xl border border-zinc-200 overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-150 select-none max-w-xl">
      {/* Header */}
      <div className="px-3.5 py-2 bg-zinc-50 border-b border-zinc-100 flex items-center justify-between text-xs text-zinc-500">
        <div className="flex items-center space-x-1.5 font-medium text-zinc-800">
          <Zap className="w-3.5 h-3.5 text-blue-600 fill-blue-600" />
          <span>Mẫu trả lời nhanh (Gõ &quot;/{cleanQuery}&quot;)</span>
        </div>
        <div className="text-[11px] text-zinc-400 flex items-center space-x-2">
          <span>
            Dùng <strong>↑ ↓</strong> di chuyển
          </span>
          <span>•</span>
          <span className="flex items-center space-x-0.5">
            <strong>Enter</strong> <CornerDownLeft className="w-3 h-3 inline ml-0.5" /> chọn
          </span>
        </div>
      </div>

      {/* List */}
      <div ref={listRef} className="max-h-60 overflow-y-auto divide-y divide-zinc-50 p-1">
        {filtered.map((item, idx) => {
          const isSelected = idx === selectedIndex;
          return (
            <div
              key={item.id}
              onClick={() => onSelect(item)}
              onMouseEnter={() => {}}
              className={`p-2.5 rounded-xl cursor-pointer transition-all flex items-start space-x-2.5 text-xs ${
                isSelected
                  ? "bg-blue-50/80 text-blue-950 font-medium border border-blue-200/80 shadow-2xs"
                  : "hover:bg-zinc-50 text-zinc-700 border border-transparent"
              }`}
            >
              {/* Shortcut badge */}
              <div className="shrink-0 pt-0.5">
                <span
                  className={`font-mono font-bold text-xs px-2 py-0.5 rounded-md ${
                    isSelected
                      ? "bg-blue-600 text-white"
                      : "bg-zinc-100 text-zinc-800 border border-zinc-200"
                  }`}
                >
                  /{item.shortcut}
                </span>
              </div>

              {/* Text content preview */}
              <div className="min-w-0 flex-1">
                <div className="flex items-center space-x-2">
                  {item.topic && (
                    <span className="text-[10px] px-1.5 py-0.2 rounded-md bg-zinc-200/60 text-zinc-600 font-medium">
                      {item.topic}
                    </span>
                  )}
                </div>
                <p className="line-clamp-2 leading-relaxed text-xs mt-0.5 opacity-90 break-words">
                  {item.content}
                </p>
              </div>

              {/* Enter badge */}
              {isSelected && (
                <div className="shrink-0 self-center hidden sm:flex items-center space-x-1 text-[11px] font-semibold text-blue-600 bg-white px-2 py-1 rounded-lg border border-blue-200 shadow-2xs">
                  <span>Enter</span>
                  <CornerDownLeft className="w-3 h-3" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
