"use client";

import React, { useState } from "react";
import { ExternalLink } from "lucide-react";

interface CustomerAvatarProps {
  name: string;
  avatar?: string;
  fbProfileUrl?: string;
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

  const resolvedFbUrl =
    fbProfileUrl ||
    (avatar?.includes("graph.facebook.com")
      ? `https://www.facebook.com/${avatar.split("/")[3]}`
      : `https://www.facebook.com`);

  const handleClick = (e: React.MouseEvent) => {
    if (!clickable) return;
    e.stopPropagation();
    if (resolvedFbUrl) {
      window.open(resolvedFbUrl, "_blank", "noopener,noreferrer");
    }
  };

  const initials = cleanName
    .split(" ")
    .filter(Boolean)
    .slice(-2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "K";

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
