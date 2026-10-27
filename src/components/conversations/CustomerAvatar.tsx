"use client";

import React, { useState } from "react";
import { ExternalLink } from "lucide-react";
import { isPureNumericPsid } from "@/lib/facebookUrlHelper";
import { useCrmStore } from "@/stores/useCrmStore";

interface CustomerAvatarProps {
  name: string;
  avatar?: string;
  customerId?: string;
  fbProfileUrl?: string;
  fbThreadUrl?: string;
  channelId?: string;
  sizeClassName?: string;
  iconSizeClassName?: string;
  showBadge?: boolean;
  badgeContent?: string;
  clickable?: boolean;
}

export function CustomerAvatar({
  name,
  avatar,
  customerId,
  fbProfileUrl,
  fbThreadUrl,
  channelId,
  sizeClassName = "w-10 h-10",
  iconSizeClassName = "w-3.5 h-3.5",
  showBadge = true,
  badgeContent = "~",
  clickable = true,
}: CustomerAvatarProps) {
  const cleanName = name || "Khách Hàng";
  const defaultFallbackUrl = `https://ui-avatars.com/api/?name=${encodeURIComponent(
    cleanName
  )}&background=0284c7&color=ffffff&size=128&bold=true`;

  const [imageSrc, setImageSrc] = useState<string>(() => {
    if (avatar && !avatar.includes("graph.facebook.com")) {
      return avatar;
    }
    return defaultFallbackUrl;
  });

  const [hasError, setHasError] = useState(false);

  const handleImageError = () => {
    if (!hasError) {
      setHasError(true);
      setImageSrc(defaultFallbackUrl);
    }
  };

  const handleClick = async (e: React.MouseEvent) => {
    if (!clickable) return;
    e.stopPropagation();

    // 1. Nếu đã có link trực tiếp hợp lệ (không phải link tìm kiếm và không phải số PSID)
    if (
      fbProfileUrl &&
      !fbProfileUrl.includes("search/people") &&
      !isPureNumericPsid(fbProfileUrl)
    ) {
      window.open(fbProfileUrl, "_blank", "noopener,noreferrer");
      return;
    }

    // 2. Mở tab mới trước để không bị trình duyệt chặn pop-up
    const newTab = window.open("about:blank", "_blank");

    try {
      const pageId = channelId ? channelId.replace(/^fb_/, "") : undefined;
      const threadMatch = fbThreadUrl?.match(/\/inbox\/(\d+)/);
      const threadId = threadMatch ? threadMatch[1] : undefined;

      const targetUrl = await useCrmStore.getState().resolveCustomerFacebookProfile({
        customerId: customerId || "",
        pageId,
        threadId,
        customerName: cleanName,
      });

      if (newTab) {
        newTab.location.href = targetUrl;
      } else {
        window.open(targetUrl, "_blank", "noopener,noreferrer");
      }
    } catch {
      const pageId = channelId ? channelId.replace(/^fb_/, "") : "1268198526371807";
      const threadMatch = fbThreadUrl?.match(/\/inbox\/(\d+)/);
      const threadId = threadMatch ? threadMatch[1] : undefined;
      const fallbackUrl = threadId
        ? `https://business.facebook.com/latest/inbox/all?asset_id=${pageId}&selected_item_id=${threadId}`
        : `https://business.facebook.com/latest/inbox/all?asset_id=${pageId}`;
      if (newTab) newTab.location.href = fallbackUrl;
      else window.open(fallbackUrl, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div
      onClick={handleClick}
      title={
        clickable
          ? `Bấm vào avatar để mở trang cá nhân Facebook của ${cleanName}`
          : cleanName
      }
      className={`relative shrink-0 group select-none ${
        clickable ? "cursor-pointer" : ""
      }`}
    >
      <div
        className={`${sizeClassName} rounded-full overflow-hidden bg-zinc-100 ring-1 ring-zinc-200/80 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:ring-2 group-hover:ring-blue-500/80 group-hover:scale-105`}
      >
        <img
          src={imageSrc}
          alt={cleanName}
          onError={handleImageError}
          className="w-full h-full object-cover"
        />

        {/* Hover Icon overlay */}
        {clickable && (
          <div className="absolute inset-0 rounded-full bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity duration-200 backdrop-blur-[0.5px]">
            <ExternalLink className="w-3.5 h-3.5 drop-shadow-xs" />
          </div>
        )}
      </div>

      {/* Messenger Indicator Badge */}
      {showBadge && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 ${iconSizeClassName} rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] font-bold border-2 border-white shadow-2xs pointer-events-none`}
        >
          {badgeContent}
        </span>
      )}
    </div>
  );
}
