"use client";

import { useState } from "react";

// Logo cac hang van chuyen (file trong public/carriers). Neu khong co file
// logo hoac tai loi thi hien ma hang dang chu (SPX, GHN...) de cot VC
// khong bao gio trong.
const CARRIER_LOGO_SRC: Record<string, string> = {
  SPX: "/carriers/spx.png",
  GHN: "/carriers/ghn.png",
  GHTK: "/carriers/ghtk.png",
  VIETTEL_POST: "/carriers/viettel-post.png",
  JT_EXPRESS: "/carriers/jt-express.png",
};

export function CarrierLogo({
  provider,
  className,
}: {
  provider?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = provider ? CARRIER_LOGO_SRC[provider] : undefined;
  if (!src || failed) {
    return <span className="font-medium text-[#515154] select-none">{provider || ""}</span>;
  }
  return (
    <img
      src={src}
      alt={provider}
      title={provider}
      onError={() => setFailed(true)}
      className={className || "h-[16px] w-auto max-w-[48px] object-contain select-none"}
    />
  );
}
