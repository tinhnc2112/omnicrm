"use client";

import React, { useState } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X, Clock, Check } from "lucide-react";

interface DateRangePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (rangeLabel: string, startDate?: string, endDate?: string) => void;
  initialPreset?: string;
}

export function DateRangePickerModal({
  isOpen,
  onClose,
  onApply,
  initialPreset = "Hôm nay",
}: DateRangePickerModalProps) {
  const [selectedPreset, setSelectedPreset] = useState(initialPreset);
  const [startDay, setStartDay] = useState(20);
  const [endDay, setEndDay] = useState(26);

  if (!isOpen) return null;

  const presets = [
    { label: "Hôm nay", range: "26/10/2026 - 26/10/2026" },
    { label: "Hôm qua", range: "25/10/2026 - 25/10/2026" },
    { label: "7 ngày qua", range: "20/10/2026 - 26/10/2026" },
    { label: "30 ngày qua", range: "26/09/2026 - 26/10/2026" },
    { label: "Tháng này", range: "01/10/2026 - 31/10/2026" },
    { label: "Tháng trước", range: "01/09/2026 - 30/09/2026" },
    { label: "Tất cả thời gian", range: "Toàn bộ lịch sử" },
  ];

  const handleApply = () => {
    onApply(selectedPreset, `${startDay}/10/2026`, `${endDay}/10/2026`);
    onClose();
  };

  // 31 days of October
  const days = Array.from({ length: 31 }, (_, i) => i + 1);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-[18px] shadow-none-2xl border border-[#D2D2D7] overflow-hidden w-full max-w-2xl flex flex-col select-none">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#D2D2D7] flex items-center justify-between bg-gray-50/70">
          <div className="flex items-center space-x-2">
            <CalendarIcon className="w-4 h-4 text-[#424245]" />
            <h3 className="text-[13px] font-medium text-[#1D1D1F]">
              Chọn Khoảng Thời Gian (Pancake Filter)
            </h3>
          </div>
          <button onClick={onClose} title="Đóng" className="w-9 h-9 flex items-center justify-center hover:bg-[#F5F5F7] rounded-lg text-[#86868B]">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Left presets + Right calendar */}
        <div className="flex flex-col md:flex-row">
          {/* Quick presets list */}
          <div className="w-full md:w-44 border-b md:border-b-0 md:border-r border-[#D2D2D7] p-2 space-y-1 bg-gray-50/50">
            {presets.map((p) => {
              const isSelected = selectedPreset === p.label;
              return (
                <button
                  key={p.label}
                  onClick={() => {
                    setSelectedPreset(p.label);
                    if (p.label === "Hôm nay") {
                      setStartDay(26);
                      setEndDay(26);
                    } else if (p.label === "7 ngày qua") {
                      setStartDay(20);
                      setEndDay(26);
                    } else if (p.label === "Tháng này") {
                      setStartDay(1);
                      setEndDay(31);
                    }
                  }}
                  className={`w-full h-9 text-left px-3 rounded-lg text-[13px] font-medium flex items-center justify-between transition-colors ${
                    isSelected
                      ? "bg-[#F5F5F7] text-[#1D1D1F] font-medium ring-1 ring-slate-200"
                      : "text-[#424245] hover:bg-[#F5F5F7]"
                  }`}
                >
                  <span>{p.label}</span>
                  {isSelected && <Check className="w-4 h-4 text-[#1D1D1F]" />}
                </button>
              );
            })}
          </div>

          {/* Calendar View */}
          <div className="flex-1 p-4 space-y-3">
            {/* Month Header */}
            <div className="flex items-center justify-between font-medium text-[13px] text-[#1D1D1F]">
              <button title="Tháng trước" className="w-9 h-9 flex items-center justify-center hover:bg-[#F5F5F7] rounded-lg text-[#6E6E73]">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span>Tháng 10, 2026</span>
              <button title="Tháng sau" className="w-9 h-9 flex items-center justify-center hover:bg-[#F5F5F7] rounded-lg text-[#6E6E73]">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Days of week */}
            <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-gray-400">
              <span>T2</span>
              <span>T3</span>
              <span>T4</span>
              <span>T5</span>
              <span>T6</span>
              <span>T7</span>
              <span>CN</span>
            </div>

            {/* Calendar Days Grid */}
            <div className="grid grid-cols-7 gap-1">
              {/* Oct 1 2026 starts on Thursday (index 3) */}
              <div />
              <div />
              <div />
              {days.map((d) => {
                const isStart = d === startDay;
                const isEnd = d === endDay;
                const inRange = d >= startDay && d <= endDay;

                return (
                  <button
                    key={d}
                    onClick={() => {
                      if (d < startDay) {
                        setStartDay(d);
                      } else {
                        setEndDay(d);
                      }
                      setSelectedPreset("Tùy chọn");
                    }}
                    className={`h-9 rounded-lg text-[13px] font-medium transition-all flex items-center justify-center ${
                      isStart || isEnd
                        ? "bg-[#F5F5F7] text-[#1D1D1F] font-medium ring-1 ring-slate-200 shadow-none"
                        : inRange
                        ? "bg-[#F5F5F7] text-blue-900"
                        : "text-[#424245] hover:bg-[#F5F5F7]"
                    }`}
                  >
                    {d}
                  </button>
                );
              })}
            </div>

            {/* Time & Selected preview */}
            <div className="flex items-center justify-between text-xs bg-gray-50 p-2 rounded-lg border border-[#D2D2D7]">
              <span className="text-gray-500 flex items-center space-x-1">
                <Clock className="w-3.5 h-3.5 text-gray-400" />
                <span>Giờ: 00:00 - 23:59</span>
              </span>
              <span className="font-medium text-[#1D1D1F]">
                {startDay}/10/2026 - {endDay}/10/2026
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 bg-gray-50 border-t border-[#D2D2D7] flex items-center justify-end space-x-2">
          <button
            onClick={onClose}
            className="h-9 px-4 rounded-lg bg-white border border-[#D2D2D7] text-[13px] font-medium text-[#424245] hover:bg-white"
          >
            Hủy
          </button>
          <button
            onClick={handleApply}
            className="h-9 px-4 rounded-lg bg-[#0071E3] hover:bg-[#0077ED] text-white text-[13px] font-medium shadow-none"
          >
            Áp dụng
          </button>
        </div>
      </div>
    </div>
  );
}
