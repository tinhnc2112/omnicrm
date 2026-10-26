import fs from "fs";
import path from "path";

export interface FbWebhookConfig {
  verifyToken: string;
  publicDomain: string;
  pageAccessToken?: string;
  pageId?: string;
  pageName?: string;
  pageAvatar?: string;
  connectedAt?: string;
}

const CONFIG_PATH = path.join(process.cwd(), "facebook_webhook_config.json");

export function getFbWebhookConfig(): FbWebhookConfig {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const data = fs.readFileSync(CONFIG_PATH, "utf-8");
      return JSON.parse(data);
    }
  } catch (e) {
    console.error("Lỗi đọc facebook_webhook_config.json:", e);
  }

  return {
    verifyToken: process.env.FB_WEBHOOK_VERIFY_TOKEN || "omnicrm_fb_webhook_2026",
    publicDomain: process.env.PUBLIC_DOMAIN || "",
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
