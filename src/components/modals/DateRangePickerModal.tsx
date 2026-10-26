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
      <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden w-full max-w-2xl flex flex-col select-none">
        {/* Header */}
        <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between bg-gray-50/70">
          <div className="flex items-center space-x-2">
            <CalendarIcon className="w-4 h-4 text-blue-600" />
            <h3 className="text-xs font-bold text-gray-900">
              Chọn Khoảng Thời Gian (Pancake Filter)
            </h3>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-gray-200 rounded text-gray-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Left presets + Right calendar */}
        <div className="flex flex-col md:flex-row">
          {/* Quick presets list */}
          <div className="w-full md:w-44 border-b md:border-b-0 md:border-r border-gray-200 p-2 space-y-1 bg-gray-50/50">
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
                  className={`w-full text-left px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-between transition-colors ${
                    isSelected
                      ? "bg-blue-600 text-white font-bold"
                      : "text-gray-700 hover:bg-gray-100"
                  }`}
                >
                  <span>{p.label}</span>
                  {isSelected && <Check className="w-3 h-3 text-white" />}
                </button>
              );
            })}
          </div>

          {/* Calendar View */}
          <div className="flex-1 p-4 space-y-3">
            {/* Month Header */}
            <div className="flex items-center justify-between font-bold text-xs text-gray-800">
              <button className="p-1 hover:bg-gray-100 rounded text-gray-500">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span>Tháng 10, 2026</span>
              <button className="p-1 hover:bg-gray-100 rounded text-gray-500">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Days of week */}
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-gray-400">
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
                    className={`h-8 rounded-lg text-xs font-semibold transition-all flex items-center justify-center ${
                      isStart || isEnd
                        ? "bg-blue-600 text-white font-extrabold shadow-2xs"
                        : inRange
                        ? "bg-blue-100 text-blue-900"
                        : "text-gray-700 hover:bg-gray-100"
                    }`}
                  >
                    {d}
                  </button>
                );
              })}
            </div>

            {/* Time & Selected preview */}
            <div className="flex items-center justify-between text-[11px] bg-gray-50 p-2 rounded-lg border border-gray-200">
              <span className="text-gray-500 flex items-center space-x-1">
                <Clock className="w-3.5 h-3.5 text-gray-400" />
                <span>Giờ: 00:00 - 23:59</span>
              </span>
              <span className="font-bold text-blue-700">
                {startDay}/10/2026 - {endDay}/10/2026
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 bg-gray-50 border-t border-gray-200 flex items-center justify-end space-x-2">
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-white"
          >
            Hủy
          </button>
          <button
            onClick={handleApply}
            className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs"
          >
            Áp dụng
          </button>
        </div>
      </div>
    </div>
  );
}
