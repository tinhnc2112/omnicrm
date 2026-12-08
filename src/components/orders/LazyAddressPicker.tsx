"use client";

// AddressPicker keo bang dia gioi JSON (~425KB) + parser: chi tai khi
// form dia chi that su hien, khong nam trong bundle chung cua trang.
import dynamic from "next/dynamic";

export const AddressPicker = dynamic(
  () => import("./AddressPicker").then((m) => m.AddressPicker),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        aria-label="Đang tải bộ chọn địa chỉ"
        className="h-10 rounded-lg border border-border bg-muted/40 animate-pulse"
      />
    ),
  }
);
