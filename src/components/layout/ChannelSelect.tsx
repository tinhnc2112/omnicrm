"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Globe } from "lucide-react";
import { ChannelIcon, platformOfChannelId } from "@/components/ChannelIcon";

type ChannelOption = { id: string; name: string; platform?: string };

/**
 * Hộp chọn trang kiểu Apple: nút tròn nền xám nhạt, không viền;
 * danh sách sổ xuống là thẻ trắng bo 14px, bóng mềm, viền sợi tóc,
 * mục đang chọn có dấu tick xanh, không dùng select thô của trình duyệt.
 */
export function ChannelSelect({
  value,
  onChange,
  channels,
  allLabel,
  fullWidth,
}: {
  value: string;
  onChange: (id: string) => void;
  channels: ChannelOption[];
  allLabel: string;
  fullWidth?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open ]);

  const selectedName =
    value === "ALL" ? allLabel : channels.find((c) => c.id === value)?.name ?? allLabel;
  const selectedChannel = value === "ALL" ? undefined : channels.find((c) => c.id === value);
  // Icon kenh cua trang dang chon (mac dinh la qua cau cho "Tat ca").
  const selectedPlatform = selectedChannel
    ? (selectedChannel.platform as string) || platformOfChannelId(selectedChannel.id, selectedChannel.name)
    : undefined;

  const itemClass = (active: boolean) =>
    `w-full flex items-center justify-between px-3 py-2 rounded-[10px] text-[13px] cursor-pointer transition-colors ${
      active ? "bg-[#F5F5F7] text-[#1D1D1F] font-medium" : "text-[#424245] hover:bg-[#F5F5F7]"
    }`;

  return (
    <div ref={ref} className={`relative ${fullWidth ? "w-full" : ""}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`h-9 pl-8 pr-3 bg-[#F5F5F7] hover:bg-[#E8E8ED] rounded-full text-[13px] text-[#1D1D1F] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
          fullWidth ? "w-full justify-between" : ""
        }`}
      >
        {selectedPlatform ? (
          <ChannelIcon
            platform={selectedPlatform}
            className="w-4 h-4 absolute left-2.5 pointer-events-none"
            textClassName="text-[9px]"
          />
        ) : (
          <Globe className="w-4 h-4 text-[#6E6E73] absolute left-2.5 pointer-events-none" />
        )}
        <span className="truncate">{selectedName}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#86868B] shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-2 w-72 max-w-[80vw] bg-white rounded-[14px] shadow-lg ring-1 ring-black/5 p-1.5 z-50">
          <button type="button" onClick={() => { onChange("ALL"); setOpen(false); }} className={itemClass(value === "ALL")}>
            <span className="flex items-center gap-2 min-w-0">
              <Globe className="w-5 h-5 text-[#6E6E73] shrink-0" />
              <span className="truncate">{allLabel}</span>
            </span>
            {value === "ALL" && <Check className="w-4 h-4 text-[#0071E3] shrink-0" />}
          </button>
          {channels.map((ch) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => { onChange(ch.id); setOpen(false); }}
              className={itemClass(value === ch.id)}
            >
              <span className="flex items-center gap-2 min-w-0">
                <ChannelIcon
                  platform={(ch.platform as string) || platformOfChannelId(ch.id, ch.name)}
                  className="w-5 h-5"
                />
                <span className="truncate">{ch.name}</span>
              </span>
              {value === ch.id && <Check className="w-4 h-4 text-[#0071E3] shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
