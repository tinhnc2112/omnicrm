import fs from "fs";
import path from "path";
import { getChannels, saveChannels } from "./dataStorage";
import { Channel } from "@/types";

export interface ConnectedPageConfig {
  pageId: string;
  pageName: string;
  pageAccessToken: string;
  pageAvatar?: string;
  connectedAt?: string;
  isActive: boolean;
  defaultWarehouseId?: string;
}

export interface FbWebhookConfig {
  verifyToken: string;
  publicDomain: string;
  pageAccessToken?: string;
  pageId?: string;
  pageName?: string;
  pageAvatar?: string;
  connectedAt?: string;
  connectedPages?: ConnectedPageConfig[];
}

const CONFIG_PATH = path.join(process.cwd(), "facebook_webhook_config.json");

export function getFbWebhookConfig(): FbWebhookConfig {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const data = fs.readFileSync(CONFIG_PATH, "utf-8");
      const config: FbWebhookConfig = JSON.parse(data);

      // Tự động chuyển đổi từ cấu hình đơn sang danh sách nhiều trang nếu cần
      if ((!config.connectedPages || config.connectedPages.length === 0) && config.pageId && config.pageAccessToken) {
        config.connectedPages = [
          {
            pageId: config.pageId,
            pageName: config.pageName || "Fanpage Facebook",
            pageAccessToken: config.pageAccessToken,
            pageAvatar: config.pageAvatar || "",
            connectedAt: config.connectedAt || new Date().toISOString(),
            isActive: true,
          },
        ];
      }

      return config;
    }
  } catch (e) {
    console.error("Lỗi đọc facebook_webhook_config.json:", e);
  }

  return {
    verifyToken: process.env.FB_WEBHOOK_VERIFY_TOKEN || "omnicrm_fb_webhook_2026",
    publicDomain: process.env.PUBLIC_DOMAIN || "",
    connectedPages: [],
  };
}

export function saveFbWebhookConfig(config: Partial<FbWebhookConfig>): FbWebhookConfig {
  const current = getFbWebhookConfig();
  const updated = { ...current, ...config };
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(updated, null, 2), "utf-8");
  } catch (e) {
    console.error("Lỗi ghi facebook_webhook_config.json:", e);
  }
  return updated;
}

export function getAllConnectedPages(): ConnectedPageConfig[] {
  const config = getFbWebhookConfig();
  return config.connectedPages || [];
}

export function addOrUpdateConnectedPage(page: ConnectedPageConfig): ConnectedPageConfig[] {
  const config = getFbWebhookConfig();
  const list = config.connectedPages ? [...config.connectedPages] : [];
  const idx = list.findIndex((p) => p.pageId === page.pageId);

  if (idx >= 0) {
    list[idx] = { ...list[idx], ...page };
  } else {
    list.push(page);
  }

  // Cập nhật cấu hình tổng và trang mặc định
  const isFirst = list.length === 1 || !config.pageId;
  saveFbWebhookConfig({
    connectedPages: list,
    ...(isFirst
      ? {
          pageId: page.pageId,
          pageName: page.pageName,
          pageAccessToken: page.pageAccessToken,
          pageAvatar: page.pageAvatar,
          connectedAt: page.connectedAt || new Date().toISOString(),
        }
      : {}),
  });

  // Đồng bộ sang channels.json
  syncConnectedPagesToChannels(list);

  return list;
}

export function removeConnectedPage(pageId: string): ConnectedPageConfig[] {
  const config = getFbWebhookConfig();
  const list = (config.connectedPages || []).filter((p) => p.pageId !== pageId);

  saveFbWebhookConfig({
    connectedPages: list,
    ...(config.pageId === pageId
      ? {
          pageId: list[0]?.pageId || "",
          pageName: list[0]?.pageName || "",
          pageAccessToken: list[0]?.pageAccessToken || "",
          pageAvatar: list[0]?.pageAvatar || "",
        }
      : {}),
  });

  syncConnectedPagesToChannels(list);
  return list;
}

export function toggleConnectedPage(pageId: string, isActive: boolean): ConnectedPageConfig[] {
  const config = getFbWebhookConfig();
  const list = (config.connectedPages || []).map((p) =>
    p.pageId === pageId ? { ...p, isActive } : p
  );
  saveFbWebhookConfig({ connectedPages: list });
  syncConnectedPagesToChannels(list);
  return list;
}

function syncConnectedPagesToChannels(pages: ConnectedPageConfig[]) {
  try {
    const channels = getChannels();
    const updatedChannels: Channel[] = [];

    // Duyệt qua tất cả các page kết nối
    for (const p of pages) {
      const channelId = `fb_${p.pageId}`;
      const existing = channels.find((c) => c.id === channelId || c.externalId === p.pageId);

      updatedChannels.push({
        id: channelId,
        name: p.pageName,
        platform: "FACEBOOK",
        avatar: p.pageAvatar || "",
        externalId: p.pageId,
        unreadCount: existing?.unreadCount || 0,
        isConnected: p.isActive,
        isCombined: existing?.isCombined ?? true,
        defaultWarehouseId: p.defaultWarehouseId || existing?.defaultWarehouseId,
      });
    }

    // Giữ lại các kênh khác (Zalo, v.v.)
    for (const c of channels) {
      if (c.platform !== "FACEBOOK") {
        updatedChannels.push(c);
      }
    }

    saveChannels(updatedChannels);
  } catch (e) {
    console.error("Lỗi đồng bộ kênh:", e);
  }
}
