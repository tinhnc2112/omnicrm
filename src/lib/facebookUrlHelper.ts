/**
 * Facebook URL Helper
 *
 * Lưu ý quan trọng về Facebook Graph API:
 * 1. Khi người dùng nhắn tin cho Fanpage, Meta chỉ trả về ID cấp theo Trang (PSID - Page-Scoped ID).
 * 2. Meta cố tình chặn truy cập trực tiếp link dạng: https://www.facebook.com/{PSID}
 *    (Facebook sẽ báo lỗi: "Trang này không hiển thị" hoặc 404 vì lý do bảo mật quyền riêng tư từ 2018).
 * 3. Cách mở hợp lệ & chuẩn xác:
 *    - Hộp thư Page (Thread URL): https://www.facebook.com/{pageId}/inbox/{threadId}/?section=messages
 *      Mở trực tiếp cuộc trò chuyện trên Hộp thư Fanpage. Tại đây, Facebook sẽ tự động hiển thị
 *      ảnh đại diện gốc và link truy cập trang cá nhân của khách ở cột bên phải.
 *    - Tìm kiếm trang cá nhân (Search URL): https://www.facebook.com/search/people/?q={customerName}
 *      Tìm trực tiếp khách hàng trên Facebook theo tên thật.
 *    - Trang cá nhân tùy chỉnh: Chỉ dùng khi khách hàng đã có username thật (không phải dãy số thuần PSID).
 */

export function isPureNumericPsid(urlOrId?: string): boolean {
  if (!urlOrId) return false;
  // Link inbox thread thì hợp lệ, không phải numeric PSID profile
  if (urlOrId.includes("/inbox/")) return false;
  if (urlOrId.includes("search/people")) return false;

  const clean = urlOrId
    .replace(/^https?:\/\/(?:www\.)?facebook\.com\/?/, "")
    .replace(/[/?#].*$/, "")
    .trim();

  // Dãy số thuần từ 8 chữ số trở lên (ID nội bộ PSID hoặc Thread ID)
  return /^\d{8,}$/.test(clean);
}

export function getFacebookInboxThreadUrl(
  threadUrl?: string,
  channelId?: string
): string {
  if (threadUrl && threadUrl.startsWith("http")) return threadUrl;
  if (threadUrl && threadUrl.startsWith("/")) return `https://www.facebook.com${threadUrl}`;

  // Trích xuất pageId từ channelId (VD: fb_1268198526371807 -> 1268198526371807)
  const pageId = channelId ? channelId.replace(/^fb_/, "") : "";
  if (pageId && /^\d+$/.test(pageId)) {
    return `https://www.facebook.com/${pageId}/inbox/`;
  }

  return "https://business.facebook.com/latest/inbox/";
}

export function getFacebookProfileOrSearchUrl(
  profileUrl?: string,
  customerName?: string
): string {
  // Nếu có profileUrl và KHÔNG phải link dãy số nội bộ PSID thì dùng
  if (
    profileUrl &&
    !isPureNumericPsid(profileUrl) &&
    profileUrl.startsWith("http")
  ) {
    return profileUrl;
  }

  const cleanName = customerName?.trim() || "Khách Hàng Facebook";
  return `https://www.facebook.com/search/people/?q=${encodeURIComponent(cleanName)}`;
}
