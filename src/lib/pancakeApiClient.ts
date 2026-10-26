/**
 * Pancake API Client
 * Kết nối chính thức với hệ sinh thái Pancake:
 * 1. Pages & Messaging API (pages.fm / developer.pancake.biz)
 * 2. POS & Logistics API (pos.pages.fm / docs.pancake.biz/pos/api)
 * 3. CRM API (crm.pancake.vn / crm.pancake.vn/developers)
 */

export interface PancakeConfig {
  pageAccessToken?: string;
  userAccessToken?: string;
  posShopId?: string;
  posApiKey?: string;
  crmWorkspaceId?: string;
  crmApiKey?: string;
}

export class PancakeApiClient {
  private config: PancakeConfig;
  private pagesBaseUrl = "https://pages.fm/api";
  private posBaseUrl = "https://pos.pages.fm/api/v1";
  private crmBaseUrl = "https://crm.pancake.vn/api";

  constructor(config: PancakeConfig = {}) {
    this.config = config;
  }

  public updateConfig(config: Partial<PancakeConfig>) {
    this.config = { ...this.config, ...config };
  }

  // =========================================================================
  // 1. PANCAKE PAGES & MESSAGING API (developer.pancake.biz)
  // =========================================================================

  /**
   * Lấy danh sách Fanpage & Zalo OA người dùng đang quản trị
   */
  async getPages(userAccessToken?: string) {
    const token = userAccessToken || this.config.userAccessToken;
    if (!token) throw new Error("Chưa cung cấp User Access Token!");

    const url = `${this.pagesBaseUrl}/v1/pages?access_token=${token}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Lỗi lấy danh sách Pages: ${res.statusText}`);
    return await res.json();
  }

  /**
   * Lấy danh sách cuộc hội thoại của Fanpage
   */
  async getConversations(pageId: string, pageAccessToken?: string, page = 1) {
    const token = pageAccessToken || this.config.pageAccessToken;
    if (!token) throw new Error("Chưa cung cấp Page Access Token!");

    const url = `${this.pagesBaseUrl}/public_api/v2/pages/${pageId}/conversations?page_access_token=${token}&page_number=${page}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Lỗi lấy danh sách hội thoại: ${res.statusText}`);
    return await res.json();
  }

  /**
   * Lấy chi tiết lịch sử tin nhắn của 1 khách hàng
   */
  async getMessages(pageId: string, conversationId: string, pageAccessToken?: string) {
    const token = pageAccessToken || this.config.pageAccessToken;
    if (!token) throw new Error("Chưa cung cấp Page Access Token!");

    const url = `${this.pagesBaseUrl}/public_api/v2/pages/${pageId}/conversations/${conversationId}/messages?page_access_token=${token}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Lỗi lấy tin nhắn: ${res.statusText}`);
    return await res.json();
  }

  /**
   * Gửi tin nhắn trả lời khách hàng qua Fanpage
   */
  async sendMessage(
    pageId: string,
    conversationId: string,
    messageText: string,
    pageAccessToken?: string
  ) {
    const token = pageAccessToken || this.config.pageAccessToken;
    if (!token) throw new Error("Chưa cung cấp Page Access Token!");

    const url = `${this.pagesBaseUrl}/public_api/v2/pages/${pageId}/conversations/${conversationId}/messages?page_access_token=${token}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: messageText,
      }),
    });
    if (!res.ok) throw new Error(`Lỗi gửi tin nhắn qua Pancake: ${res.statusText}`);
    return await res.json();
  }

  /**
   * Gắn hoặc gỡ nhãn (Tag) trên hội thoại
   */
  async updateConversationTags(
    pageId: string,
    conversationId: string,
    tagIds: string[],
    pageAccessToken?: string
  ) {
    const token = pageAccessToken || this.config.pageAccessToken;
    if (!token) throw new Error("Chưa cung cấp Page Access Token!");

    const url = `${this.pagesBaseUrl}/public_api/v2/pages/${pageId}/conversations/${conversationId}/tags?page_access_token=${token}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tag_ids: tagIds }),
    });
    return await res.json();
  }

  // =========================================================================
  // 2. PANCAKE POS & LOGISTICS API (docs.pancake.biz/pos/api)
  // =========================================================================

  /**
   * Lấy danh sách sản phẩm và tồn kho từ Pancake POS
   */
  async getPosProducts(shopId?: string, apiKey?: string) {
    const sId = shopId || this.config.posShopId;
    const key = apiKey || this.config.posApiKey;
    if (!sId || !key) throw new Error("Chưa cung cấp Shop ID hoặc POS API Key!");

    const url = `${this.posBaseUrl}/shops/${sId}/products?api_key=${key}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Lỗi lấy sản phẩm POS: ${res.statusText}`);
    return await res.json();
  }

  /**
   * Lấy danh sách biến thể (Variations: 100g, 200g...) và tồn thực tế/tồn có thể bán
   */
  async getPosVariations(shopId?: string, apiKey?: string) {
    const sId = shopId || this.config.posShopId;
    const key = apiKey || this.config.posApiKey;
    if (!sId || !key) throw new Error("Chưa cung cấp Shop ID hoặc POS API Key!");

    const url = `${this.posBaseUrl}/shops/${sId}/products/variations?api_key=${key}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Lỗi lấy biến thể POS: ${res.statusText}`);
    return await res.json();
  }

  /**
   * Tạo đơn hàng mới đẩy sang Pancake POS & Đơn vị vận chuyển
   */
  async createPosOrder(orderPayload: any, shopId?: string, apiKey?: string) {
    const sId = shopId || this.config.posShopId;
    const key = apiKey || this.config.posApiKey;
    if (!sId || !key) throw new Error("Chưa cung cấp Shop ID hoặc POS API Key!");

    const url = `${this.posBaseUrl}/shops/${sId}/orders?api_key=${key}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(orderPayload),
    });
    if (!res.ok) throw new Error(`Lỗi tạo đơn hàng POS: ${res.statusText}`);
    return await res.json();
  }

  /**
   * Lấy danh sách đơn hàng từ Pancake POS
   */
  async getPosOrders(shopId?: string, apiKey?: string, page = 1, status?: string) {
    const sId = shopId || this.config.posShopId;
    const key = apiKey || this.config.posApiKey;
    if (!sId || !key) throw new Error("Chưa cung cấp Shop ID hoặc POS API Key!");

    let url = `${this.posBaseUrl}/shops/${sId}/orders?api_key=${key}&page_number=${page}`;
    if (status) url += `&status=${status}`;

    const res = await fetch(url);
    if (!res.ok) throw new Error(`Lỗi lấy đơn hàng POS: ${res.statusText}`);
    return await res.json();
  }

  /**
   * Lấy link in phiếu gửi hàng ĐVVC dạng PDF
   */
  async getShippingDocument(orderId: string, shopId?: string, apiKey?: string) {
    const sId = shopId || this.config.posShopId;
    const key = apiKey || this.config.posApiKey;
    if (!sId || !key) throw new Error("Chưa cung cấp Shop ID hoặc POS API Key!");

    const url = `${this.posBaseUrl}/shops/${sId}/orders/${orderId}/get_logistics_shipping_document?api_key=${key}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Lỗi tạo phiếu in vận đơn: ${res.statusText}`);
    return await res.json();
  }

  // =========================================================================
  // 3. PANCAKE CRM API (crm.pancake.vn/developers)
  // =========================================================================

  /**
   * Tra cứu thông tin khách hàng, số đơn đã mua & cảnh báo bom hàng
   */
  async getCrmCustomerByPhone(phone: string, workspaceId?: string, apiKey?: string) {
    const wsId = workspaceId || this.config.crmWorkspaceId;
    const key = apiKey || this.config.crmApiKey;
    if (!wsId || !key) throw new Error("Chưa cung cấp CRM Workspace ID hoặc API Key!");

    const url = `${this.crmBaseUrl}/workspaces/${wsId}/Contact/records?api_key=${key}&phone=${encodeURIComponent(
      phone
    )}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Lỗi tra cứu khách hàng CRM: ${res.statusText}`);
    return await res.json();
  }

  /**
   * Tạo hồ sơ khách hàng mới trên CRM
   */
  async createCrmCustomer(customerData: any, workspaceId?: string, apiKey?: string) {
    const wsId = workspaceId || this.config.crmWorkspaceId;
    const key = apiKey || this.config.crmApiKey;
    if (!wsId || !key) throw new Error("Chưa cung cấp CRM Workspace ID hoặc API Key!");

    const url = `${this.crmBaseUrl}/workspaces/${wsId}/Contact/records?api_key=${key}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(customerData),
    });
    return await res.json();
  }
}

// Singleton export
export const pancakeClient = new PancakeApiClient({
  posShopId: process.env.PANCAKE_POS_SHOP_ID,
  posApiKey: process.env.PANCAKE_POS_API_KEY,
  pageAccessToken: process.env.PANCAKE_PAGE_ACCESS_TOKEN,
  crmWorkspaceId: process.env.PANCAKE_CRM_WORKSPACE_ID,
  crmApiKey: process.env.PANCAKE_CRM_API_KEY,
});
