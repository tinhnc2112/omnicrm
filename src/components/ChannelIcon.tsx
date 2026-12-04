// Bieu tuong kenh nho dung chung trong app (hoi thoai, danh sach trang, don hang).
// Facebook = logo f gradient, Zalo = o xanh chu Z, TikTok = o den chu t,
// Instagram = gradient, Shopee = o cam. Khop voi OrderChannelIcon o trang Don hang.

export type ChannelPlatformLike =
  | "FACEBOOK"
  | "ZALO"
  | "TIKTOK"
  | "INSTAGRAM"
  | "SHOPEE";

export function platformOfChannelId(
  channelId?: string,
  channelName?: string
): ChannelPlatformLike {
  const id = (channelId || "").toLowerCase();
  const name = (channelName || "").toLowerCase();
  if (id.startsWith("zalo") || id.includes("zalo") || name.includes("zalo"))
    return "ZALO";
  if (
    id.startsWith("tiktok") ||
    id.includes("tiktok") ||
    name.includes("tiktok")
  )
    return "TIKTOK";
  if (id.includes("instagram") || name.includes("instagram"))
    return "INSTAGRAM";
  if (id.includes("shopee") || name.includes("shopee")) return "SHOPEE";
  return "FACEBOOK";
}

export function ChannelIcon({
  platform,
  className = "w-5 h-5",
  textClassName = "text-[11px]",
}: {
  platform?: string;
  className?: string;
  textClassName?: string;
}) {
  const p = (platform || "FACEBOOK").toUpperCase();
  if (p === "ZALO") {
    return (
      <span
        className={`${className} rounded-[6px] bg-[#0068FF] text-white flex items-center justify-center font-bold ${textClassName} leading-none shrink-0`}
      >
        Z
      </span>
    );
  }
  if (p === "TIKTOK") {
    return (
      <span
        className={`${className} rounded-[6px] bg-black text-white flex items-center justify-center font-bold ${textClassName} leading-none shrink-0`}
      >
        t
      </span>
    );
  }
  if (p === "INSTAGRAM") {
    return (
      <span className={`${className} shrink-0`}>
        <svg viewBox="0 0 24 24" className="w-full h-full">
          <defs>
            <linearGradient id="ig-icon-grad" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#feda75" />
              <stop offset="25%" stopColor="#fa7e1e" />
              <stop offset="50%" stopColor="#d62976" />
              <stop offset="75%" stopColor="#962fbf" />
              <stop offset="100%" stopColor="#4f5bd5" />
            </linearGradient>
          </defs>
          <rect width="24" height="24" rx="6" fill="url(#ig-icon-grad)" />
          <rect
            x="5"
            y="5"
            width="14"
            height="14"
            rx="4"
            fill="none"
            stroke="white"
            strokeWidth="1.6"
          />
          <circle cx="12" cy="12" r="3.2" fill="none" stroke="white" strokeWidth="1.6" />
          <circle cx="17" cy="7" r="1.1" fill="white" />
        </svg>
      </span>
    );
  }
  if (p === "SHOPEE") {
    return (
      <span
        className={`${className} rounded-[6px] bg-[#EE4D2D] text-white flex items-center justify-center font-bold ${textClassName} leading-none shrink-0`}
      >
        S
      </span>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-label="Facebook">
      <defs>
        <linearGradient id="fb-icon-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#18ACFE" />
          <stop offset="100%" stopColor="#0163E0" />
        </linearGradient>
      </defs>
      <path
        fill="url(#fb-icon-grad)"
        d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"
      />
    </svg>
  );
}
