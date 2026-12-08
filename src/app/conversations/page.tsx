"use client";

import React, { useState } from "react";
import { ConversationListColumn } from "@/components/conversations/ConversationListColumn";
import { ChatMiddleColumn } from "@/components/conversations/ChatMiddleColumn";
import dynamic from "next/dynamic";
// Cot POS keo AddressPicker + JSON dia gioi: tach chunk rieng, khong
// nam trong bundle ban dau cua danh sach/chat.
const PosOrderRightColumn = dynamic(
  () => import("@/components/conversations/PosOrderRightColumn").then((m) => m.PosOrderRightColumn),
  { ssr: false }
);

export default function ConversationsPage() {
  // Mobile: chi hien 1 cot 1 luc (danh sach HOAC khung chat).
  // Desktop (md+): hien du 3 cot nhu cu.
  const [mobileChatOpen, setMobileChatOpen] = useState(false);

  return (
    <div className="h-[calc(100dvh-57px-env(safe-area-inset-bottom))] md:h-[calc(100dvh-56px)] w-full overflow-hidden flex bg-gray-100 text-sm">
      {/* Cột trái: 25% width - Danh sách hội thoại.
          Mobile: full màn hình khi chưa mở chat, ẩn khi đang xem chat. */}
      <ConversationListColumn
        className={mobileChatOpen ? "hidden md:flex" : ""}
        onSelectConversation={() => setMobileChatOpen(true)}
      />

      {/* Cột giữa: 45% width - Khung Chat & Tương tác.
          Mobile: full màn hình khi đã mở chat, ẩn khi đang xem danh sách. */}
      <ChatMiddleColumn
        className={mobileChatOpen ? "" : "hidden md:flex"}
        onBackToList={() => setMobileChatOpen(false)}
      />

      {/* Cột phải: 30% width - Thông tin Khách & Tạo Đơn Nhanh POS.
          Chi hien tren desktop; mobile an (xem thong tin khach trong chi tiet don). */}
      <PosOrderRightColumn />
    </div>
  );
}
