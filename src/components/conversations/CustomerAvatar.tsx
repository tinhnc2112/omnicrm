"use client";

import React, { useState } from "react";
import { ExternalLink } from "lucide-react";
import {
  getFacebookInboxThreadUrl,
  getFacebookProfileOrSearchUrl,
  isPureNumericPsid,
} from "@/lib/facebookUrlHelper";

interface CustomerAvatarProps {
  name: string;
  avatar?: string;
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

  // Ưu tiên 1: Mở thẳng cuộc trò chuyện trên Hộp thư Fanpage (Facebook Page Inbox)
  // Ưu tiên 2: Mở trang cá nhân tùy chỉnh hợp lệ (không phải ID dãy số PSID bị chặn)
  // Ưu tiên 3: Tìm kiếm trang cá nhân theo tên thật trên Facebook
  const resolvedTargetUrl =
    (fbThreadUrl && fbThreadUrl.startsWith("http")
      ? fbThreadUrl
      : fbProfileUrl && !isPureNumericPsid(fbProfileUrl)
      ? fbProfileUrl
      : fbThreadUrl
      ? getFacebookInboxThreadUrl(fbThreadUrl, channelId)
      : getFacebookProfileOrSearchUrl(fbProfileUrl, cleanName));

  const handleClick = (e: React.MouseEvent) => {
    if (!clickable) return;
    e.stopPropagation();
    if (resolvedTargetUrl) {
      window.open(resolvedTargetUrl, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div
      onClick={handleClick}
      title={
        clickable
          ? `Bấm vào avatar để mở Hộp thư / Facebook của ${cleanName}`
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
