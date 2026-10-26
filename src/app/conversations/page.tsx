"use client";

import React from "react";
import { ConversationListColumn } from "@/components/conversations/ConversationListColumn";
import { ChatMiddleColumn } from "@/components/conversations/ChatMiddleColumn";
import { PosOrderRightColumn } from "@/components/conversations/PosOrderRightColumn";

export default function ConversationsPage() {
  return (
    <div className="h-[calc(100vh-56px)] w-full overflow-hidden flex bg-gray-100">
      {/* Cột trái: 25% width - Danh sách hội thoại */}
      <ConversationListColumn />

      {/* Cột giữa: 45% width - Khung Chat & Tương tác */}
      <ChatMiddleColumn />

      {/* Cột phải: 30% width - Thông tin Khách & Tạo Đơn Nhanh POS */}
      <PosOrderRightColumn />
    </div>
  );
}
