import fs from "fs";
import path from "path";
import { Channel, Order, Product, Warehouse } from "@/types";
import { getFbWebhookConfig } from "./webhookConfig";

const DATA_DIR = path.join(process.cwd(), "data");

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJsonFile<T>(filename: string, defaultValue: T): T {
  ensureDir();
  const filePath = path.join(DATA_DIR, filename);
  try {
    if (fs.existsSync(filePath)) {
      const data = fs.readFileSync(filePath, "utf-8");
      return JSON.parse(data) as T;
    }
  } catch (e) {
    console.error(`Lỗi đọc file ${filename}:`, e);
  }
  return defaultValue;
}

function writeJsonFile<T>(filename: string, data: T) {
  ensureDir();
  const filePath = path.join(DATA_DIR, filename);
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
  } catch (e) {
    console.error(`Lỗi ghi file ${filename}:`, e);
  }
}

// 1. KHO HÀNG (WAREHOUSES)
export function getWarehouses(): Warehouse[] {
  return readJsonFile<Warehouse[]>("warehouses.json", []);
}

export function saveWarehouses(warehouses: Warehouse[]) {
  writeJsonFile("warehouses.json", warehouses);
}

// 2. SẢN PHẨM (PRODUCTS)
export function getProducts(): Product[] {
  return readJsonFile<Product[]>("products.json", []);
}

export function saveProducts(products: Product[]) {
  writeJsonFile("products.json", products);
}

// 3. ĐƠN HÀNG (ORDERS)
export function getOrders(): Order[] {
  return readJsonFile<Order[]>("orders.json", []);
}

export function saveOrders(orders: Order[]) {
  writeJsonFile("orders.json", orders);
}

// 4. KÊNH / FANPAGE (CHANNELS)
export function getChannels(): Channel[] {
  const customChannels = readJsonFile<Channel[]>("channels.json", []);
  const fbConfig = getFbWebhookConfig();

  // Tự động thêm Fanpage Facebook đang kết nối nếu có
  if (fbConfig.pageId) {
    const exists = customChannels.some((c) => c.externalId === fbConfig.pageId);
    if (!exists) {
      const fbChannel: Channel = {
        id: `fb_${fbConfig.pageId}`,
        name: fbConfig.pageName || "Fanpage Facebook",
        platform: "FACEBOOK",
        avatar: fbConfig.pageAvatar || "",
        externalId: fbConfig.pageId,
        unreadCount: 0,
        isConnected: true,
      };
      customChannels.unshift(fbChannel);
      writeJsonFile("channels.json", customChannels);
    }
  }

  return customChannels;
}

export function saveChannels(channels: Channel[]) {
  writeJsonFile("channels.json", channels);
}
