import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { isPureNumericPsid } from "@/lib/facebookUrlHelper";

const CONFIG_PATH = path.join(process.cwd(), "facebook_webhook_config.json");
const MESSAGES_STORE_PATH = path.join(process.cwd(), "real_messages_store.json");

function getStoredConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
    }
  } catch (e) {
    console.error("Error reading config:", e);
  }
  return {};
}

function getMessagesStore() {
  try {
    if (fs.existsSync(MESSAGES_STORE_PATH)) {
      return JSON.parse(fs.readFileSync(MESSAGES_STORE_PATH, "utf8"));
    }
  } catch (e) {
    console.error("Error reading messages store:", e);
  }
  return { conversations: [], customers: {}, messages: {} };
}

function saveMessagesStore(data: any) {
  try {
    fs.writeFileSync(MESSAGES_STORE_PATH, JSON.stringify(data, null, 2), "utf8");
    return true;
  } catch (e) {
    console.error("Error saving messages store:", e);
    return false;
  }
}

export async function POST(req: Request) {
  try {
    const {
      customerId,
      pageId: inputPageId,
      threadId: inputThreadId,
      customerPsid,
      customerName,
      directProfileUrl,
      globalUid: inputGlobalUid,
    } = await req.json();

    const searchUrl = `https://www.facebook.com/search/people/?q=${encodeURIComponent(customerName || "Khách Hàng Facebook")}`;

    const store = getMessagesStore();

    // 0. Nếu Client đã giải mã được qua Extension và gửi lên để lưu vĩnh viễn
    if (directProfileUrl && customerId) {
      const avatarUrl = inputGlobalUid
        ? `https://graph.facebook.com/${inputGlobalUid}/picture?type=normal`
        : undefined;

      if (store.customers?.[customerId]) {
        store.customers[customerId].fbProfileUrl = directProfileUrl;
        if (inputGlobalUid) store.customers[customerId].fbGlobalUid = inputGlobalUid;
        if (avatarUrl) store.customers[customerId].avatar = avatarUrl;
      }
      if (store.conversations) {
        const convs = store.conversations.filter((c: any) => c.customerId === customerId);
        for (const c of convs) {
          c.customerFbProfileUrl = directProfileUrl;
          if (avatarUrl) c.customerAvatar = avatarUrl;
        }
      }
      saveMessagesStore(store);
      return NextResponse.json({
        ok: true,
        profileUrl: directProfileUrl,
        globalUid: inputGlobalUid || null,
        avatarUrl,
        source: "saved_from_extension",
      });
    }
    const existingCustomer = customerId ? store.customers?.[customerId] : null;

    // 1. Nếu khách đã có link trực tiếp hợp lệ (không phải link tìm kiếm và không phải dãy số PSID lỗi)
    if (
      existingCustomer?.fbProfileUrl &&
      !existingCustomer.fbProfileUrl.includes("search/people") &&
      !isPureNumericPsid(existingCustomer.fbProfileUrl)
    ) {
      return NextResponse.json({
        ok: true,
        profileUrl: existingCustomer.fbProfileUrl,
        globalUid: existingCustomer.fbGlobalUid || null,
        source: "cached",
      });
    }

    const cfg = getStoredConfig();
    const fbCookie = cfg.facebookCookie;

    // 2. Nếu chưa có Cookie Facebook trong Cài đặt -> Trả về link tìm kiếm
    if (!fbCookie) {
      return NextResponse.json({
        ok: true,
        profileUrl: searchUrl,
        source: "search_fallback",
        message: "Chưa cấu hình Facebook Cookie trong Cài đặt",
      });
    }

    // 3. Chuẩn bị pageId và threadId
    const pageId = inputPageId || cfg.pageId || "1268198526371807";
    let threadId = inputThreadId;

    if (!threadId && existingCustomer?.fbThreadUrl) {
      const match = existingCustomer.fbThreadUrl.match(/\/inbox\/(\d+)/);
      if (match) threadId = match[1];
    }

    if (!threadId && customerId) {
      const conv = store.conversations?.find((c: any) => c.customerId === customerId);
      if (conv?.customerFbThreadUrl) {
        const match = conv.customerFbThreadUrl.match(/\/inbox\/(\d+)/);
        if (match) threadId = match[1];
      }
    }

    // 4. Giải mã Global UID trực tiếp từ Facebook bằng Cookie
    let resolvedUid: string | null = null;

    try {
      // Ưu tiên gọi Meta Business Suite Inbox hoặc Facebook Inbox thread
      const targetUrls = [
        threadId
          ? `https://business.facebook.com/latest/inbox/messenger?asset_id=${pageId}&selected_item_id=${threadId}`
          : null,
        threadId
          ? `https://www.facebook.com/${pageId}/inbox/${threadId}/?section=messages`
          : null,
        `https://business.facebook.com/latest/inbox/all?asset_id=${pageId}`,
      ].filter(Boolean) as string[];

      for (const url of targetUrls) {
        if (resolvedUid) break;

        const res = await fetch(url, {
          headers: {
            Cookie: fbCookie,
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
          },
          redirect: "follow",
        });

        if (res.ok) {
          const html = await res.text();

          // Regex tìm UID toàn cục giống cơ chế Pancake v2:
          // 1. "other_user_id":"1000..."
          // 2. "target_id":"1000..."
          // 3. "user_id":"1000..." đi cùng tên khách
          const patterns = [
            /"other_user_id"\s*:\s*"(\d{8,})"/,
            /"page_comm_item_for_message_thread"\s*:\s*\{[^}]*"target_id"\s*:\s*"(\d{8,})"/,
            /"commItem"\s*:\s*\{[^}]*"target_id"\s*:\s*"(\d{8,})"/,
            /"target_id"\s*:\s*"(\d{8,})"/,
          ];

          for (const pat of patterns) {
            const m = html.match(pat);
            if (m && m[1] && m[1] !== pageId && m[1] !== cfg.facebookAdminUid) {
              resolvedUid = m[1];
              break;
            }
          }
        }
      }
    } catch (fetchErr) {
      console.warn("Error calling Facebook with cookie:", fetchErr);
    }

    // 5. Nếu giải mã được UID -> Lưu vĩnh viễn vào store
    if (resolvedUid) {
      const directProfileUrl = `https://www.facebook.com/${resolvedUid}`;

      if (customerId && store.customers?.[customerId]) {
        store.customers[customerId].fbProfileUrl = directProfileUrl;
        store.customers[customerId].fbGlobalUid = resolvedUid;
      }

      if (customerId && store.conversations) {
        const convs = store.conversations.filter((c: any) => c.customerId === customerId);
        for (const c of convs) {
          c.customerFbProfileUrl = directProfileUrl;
        }
      }

      saveMessagesStore(store);

      return NextResponse.json({
        ok: true,
        profileUrl: directProfileUrl,
        globalUid: resolvedUid,
        source: "resolved_live",
      });
    }

    // 6. Nếu không bóc tách được UID -> Fallback về tìm kiếm theo tên
    return NextResponse.json({
      ok: true,
      profileUrl: searchUrl,
      source: "search_fallback",
    });
  } catch (error: any) {
    console.error("resolve-profile error:", error);
    return NextResponse.json(
      { ok: false, error: error.message || "Lỗi giải mã profile" },
      { status: 500 }
    );
  }
}
