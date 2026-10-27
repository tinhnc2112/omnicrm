/**
 * Meta Facebook Graph API Client v21.0
 * Kết nối trực tiếp chính chủ Meta (Facebook), độc lập 100%, không qua trung gian.
 */

export interface MetaSendResponse {
  recipient_id: string;
  message_id: string;
}

export interface MetaPageProfile {
  id: string;
  name: string;
  picture?: {
    data?: {
      url?: string;
    };
  };
}

export class MetaFacebookClient {
  private apiVersion = "v21.0";
  private baseUrl = "https://graph.facebook.com";

  /**
   * 1. Gửi tin nhắn văn bản trực tiếp đến Messenger của khách
   * POST https://graph.facebook.com/v21.0/me/messages?access_token=...
   */
  async sendMessage(
    pageAccessToken: string,
    recipientPsid: string,
    text: string
  ): Promise<MetaSendResponse> {
    const url = `${this.baseUrl}/${this.apiVersion}/me/messages?access_token=${pageAccessToken}`;

    const payload = {
      recipient: { id: recipientPsid },
      messaging_type: "RESPONSE",
      message: { text: text.trim() },
    };

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Lỗi gửi tin nhắn qua Meta Graph API");
    }

    return data;
  }

  /**
   * 1b. Gửi file đính kèm / hình ảnh qua Messenger
   */
  async sendAttachment(
    pageAccessToken: string,
    recipientPsid: string,
    type: "image" | "file" | "video" | "audio",
    url: string
  ): Promise<MetaSendResponse> {
    const apiUrl = `${this.baseUrl}/${this.apiVersion}/me/messages?access_token=${pageAccessToken}`;

    const payload = {
      recipient: { id: recipientPsid },
      messaging_type: "RESPONSE",
      message: {
        attachment: {
          type,
          payload: {
            url,
            is_reusable: true,
          },
        },
      },
    };

    const res = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Lỗi gửi file đính kèm qua Meta Graph API");
    }

    return data;
  }

  /**
   * 2. Lấy thông tin Fanpage từ Page Access Token
   * GET https://graph.facebook.com/v21.0/me?fields=id,name,picture&access_token=...
   */
  async getPageProfile(pageAccessToken: string): Promise<MetaPageProfile> {
    const url = `${this.baseUrl}/${this.apiVersion}/me?fields=id,name,picture.type(large)&access_token=${pageAccessToken}`;

    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Token Facebook không hợp lệ hoặc đã hết hạn");
    }

    return data;
  }

  /**
   * 3. Lấy tên và avatar của khách hàng từ Facebook PSID
   * GET https://graph.facebook.com/v21.0/{PSID}?fields=id,name,profile_pic&access_token=...
   */
  async getUserProfile(userPsid: string, pageAccessToken: string) {
    const url = `${this.baseUrl}/${this.apiVersion}/${userPsid}?fields=id,name,first_name,last_name,profile_pic&access_token=${pageAccessToken}`;

    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok) {
      // Nếu không lấy được do chính sách quyền riêng tư, trả về ID
      return { id: userPsid, name: "Khách Hàng Facebook" };
    }

    return data;
  }

  /**
   * 4. Đăng ký nhận Webhook cho Fanpage (Subscribed Apps)
   * POST https://graph.facebook.com/v21.0/{page_id}/subscribed_apps
   */
  async subscribePageToWebhook(pageId: string, pageAccessToken: string) {
    const url = `${this.baseUrl}/${this.apiVersion}/${pageId}/subscribed_apps?subscribed_fields=messages,messaging_postbacks,message_reads&access_token=${pageAccessToken}`;

    const res = await fetch(url, { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Lỗi đăng ký Webhook với Fanpage");
    }

    return data.success === true;
  }

  /**
   * 5. Lấy danh sách hội thoại thực tế của Fanpage từ Graph API (hỗ trợ phân trang lấy toàn bộ hội thoại và tin nhắn)
   * GET https://graph.facebook.com/v21.0/{page_id}/conversations?fields=...
   */
  async getConversations(
    pageId: string,
    pageAccessToken: string,
    maxConversations = 250
  ) {
    const allConversations: any[] = [];
    const fields =
      "id,snippet,updated_time,unread_count,link,participants{id,name,email},messages.limit(25){id,message,created_time,from,attachments{id,mime_type,name,size,file_url,image_data,video_data},sticker}";
    const batchLimit = Math.min(maxConversations, 50);
    let nextUrl: string | null = `${this.baseUrl}/${this.apiVersion}/${pageId}/conversations?fields=${fields}&limit=${batchLimit}&access_token=${pageAccessToken}`;

    while (nextUrl && allConversations.length < maxConversations) {
      try {
        const res: Response = await fetch(nextUrl);
        const data: any = await res.json();
        if (!res.ok) {
          console.error("Lỗi lấy trang hội thoại từ Facebook:", data.error?.message);
          break;
        }

        const batch = data.data || [];
        if (batch.length === 0) break;

        allConversations.push(...batch);

        nextUrl = data.paging?.next || null;
      } catch (e) {
        console.error("Lỗi gọi Facebook Graph API khi phân trang:", e);
        break;
      }
    }

    return allConversations;
  }
}

export const metaClient = new MetaFacebookClient();
