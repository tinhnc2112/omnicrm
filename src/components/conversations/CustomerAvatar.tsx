"use client";

import React, { useState, useEffect, useMemo } from "react";
import { ExternalLink } from "lucide-react";
import { isPureNumericPsid, safeFacebookUrl } from "@/lib/facebookUrlHelper";
import { useCrmStore } from "@/stores/useCrmStore";
import { platformOfChannelId } from "@/components/ChannelIcon";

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

// Bảng màu gradient hiện đại cho avatar khách hàng theo phong cách Pancake / Slack
const AVATAR_GRADIENTS = [
  "from-blue-500 to-indigo-600",
  "from-emerald-500 to-teal-600",
  "from-violet-500 to-purple-600",
  "from-rose-500 to-pink-600",
  "from-amber-500 to-orange-600",
  "from-cyan-500 to-blue-600",
  "from-fuchsia-500 to-pink-600",
  "from-teal-500 to-emerald-600",
];

function getInitials(name: string): string {
  if (!name) return "KH";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].substring(0, 2).toUpperCase();
  }
  const first = parts[0][0];
  const last = parts[parts.length - 1][0];
  return (first + last).toUpperCase();
}

function getGradientForName(name: string): string {
  if (!name) return AVATAR_GRADIENTS[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % AVATAR_GRADIENTS.length;
  return AVATAR_GRADIENTS[index];
}

export const CustomerAvatar = React.memo(function CustomerAvatar({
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
  const cleanName = name || "Khách Hàng Facebook";
  const initials = useMemo(() => getInitials(cleanName), [cleanName]);
  const initialsSize = sizeClassName.includes("w-4") || sizeClassName.includes("w-5") ? "text-[7px]" : sizeClassName.includes("w-6") || sizeClassName.includes("w-7") ? "text-[10px]" : "text-xs";

  // Kiểm tra xem avatar có phải là ảnh thực không: ảnh Facebook CDN
  // (fbcdn / scontent) hoặc ảnh đại diện qua graph.facebook.com/picture
  // (trình duyệt tự theo redirect sang fbcdn khi tải), hoặc ảnh Zalo CDN
  // (zadn.vn). Loại trừ ảnh chữ cái tạm (ui-avatars) và ảnh bóng xám mặc định.
  const isRealPhoto = Boolean(
    avatar &&
      (avatar.includes("fbcdn.net") ||
        avatar.includes("scontent") ||
        avatar.includes("graph.facebook.com") ||
        avatar.includes("zadn.vn")) &&
      !avatar.includes("ui-avatars.com") &&
      !avatar.includes("84628273_176159830277856") // Loại bỏ ảnh bóng xám mặc định
  );

  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [avatar]);

  const handleClick = async (e: React.MouseEvent) => {
    if (!clickable) return;
    e.stopPropagation();

    // 1. Nếu đã có link trực tiếp hợp lệ (không phải link tìm kiếm và không phải số PSID)
    const safeProfileUrl = safeFacebookUrl(fbProfileUrl);
    if (
      safeProfileUrl &&
      !safeProfileUrl.includes("search/people") &&
      !isPureNumericPsid(safeProfileUrl)
    ) {
      window.open(safeProfileUrl, "_blank", "noopener,noreferrer");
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

      const safeTargetUrl = safeFacebookUrl(targetUrl);
      if (!safeTargetUrl) {
        newTab?.close();
        return;
      }
      if (newTab) {
        newTab.location.href = safeTargetUrl;
      } else {
        window.open(safeTargetUrl, "_blank", "noopener,noreferrer");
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
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? `Mở trang Facebook của ${cleanName}` : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                void handleClick(e as unknown as React.MouseEvent);
              }
            }
          : undefined
      }
      title={
        clickable
          ? `Bấm vào avatar để mở trang Facebook của ${cleanName}`
          : cleanName
      }
      className={`relative shrink-0 group select-none ${
        clickable ? "cursor-pointer" : ""
      }`}
    >
      <div
        className={`${sizeClassName} rounded-full overflow-hidden ring-1 ring-zinc-200/80 shadow-xs flex items-center justify-center transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:ring-2 group-hover:ring-blue-500/80 group-hover:scale-105`}
      >
        {isRealPhoto && !imageError ? (
          <img
            src={avatar}
            alt={cleanName}
            loading="lazy"
            decoding="async"
            onError={() => setImageError(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div
            className={`w-full h-full bg-[#F5F5F7] flex items-center justify-center text-[#1877F2] font-medium ${initialsSize} select-none leading-none translate-y-[1px]`}
          >
            {initials}
          </div>
        )}

        {/* Hover Icon overlay */}
        {clickable && (
          <div className="absolute inset-0 rounded-full bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity duration-200 backdrop-blur-[0.5px]">
            <ExternalLink className="w-3.5 h-3.5 drop-shadow-xs" />
          </div>
        )}
      </div>

      {/* Huy hieu kenh nho goc duoi phai: Zalo = chu Z nen xanh duong,
          Facebook = chu f nen xanh Facebook, mac dinh la f. */}
      {showBadge &&
        (() => {
          const platform = platformOfChannelId(channelId);
          const isZalo = platform === "ZALO";
          const isTiktok = platform === "TIKTOK";
          return (
            <span
              className={`absolute -bottom-0.5 -right-0.5 ${iconSizeClassName} rounded-full ${
                isZalo ? "bg-[#0068FF]" : isTiktok ? "bg-black" : "bg-[#1877F2]"
              } text-white flex items-center justify-center text-[10px] font-bold border-2 border-white shadow-2xs pointer-events-none`}
            >
              {isZalo ? "Z" : isTiktok ? "t" : "f"}
            </span>
          );
        })()}
    </div>
  );
});
