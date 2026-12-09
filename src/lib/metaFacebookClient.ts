/**
 * Meta Facebook Graph API Client v21.0
 * Kết nối trực tiếp chính chủ Meta (Facebook), độc lập 100%, không qua trung gian.
 */

export interface MetaSendResponse {
  recipient_id: string;
  message_id: string;
}

export class MetaApiError extends Error {
  metaCode?: number;
  metaSubcode?: number;
  constructor(message: string, metaCode?: number, metaSubcode?: number) {
    super(message);
    this.name = "MetaApiError";
    this.metaCode = metaCode;
    this.metaSubcode = metaSubcode;
  }
}

function throwMetaError(data: any, fallback: string): never {
  throw new MetaApiError(
    data?.error?.message || fallback,
    data?.error?.code,
    data?.error?.error_subcode
  );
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
      throwMetaError(data, "Lỗi gửi tin nhắn qua Meta Graph API");
    }

    return data;
  }

  /**
   * 1a. Gửi tin cập nhật đơn hàng qua Message Tag POST_PURCHASE_UPDATE.
   * Meta cho phép loại tin này cả khi đã quá cửa sổ 24h (tin RESPONSE
   * thường sẽ bị lỗi #10). CHỈ dùng cho tin báo trạng thái đơn hàng thật
   * (đã xác nhận / đang chuẩn bị / đang giao / đã giao). TUYỆT ĐỐI không
   * dùng cho quảng cáo, chào hàng hay chat thường — Meta có thể phạt hoặc
   * khóa quyền gửi tin của app.
   * POST https://graph.facebook.com/v21.0/me/messages?access_token=...
   */
  async sendOrderUpdateMessage(
    pageAccessToken: string,
    recipientPsid: string,
    text: string
  ): Promise<MetaSendResponse> {
    const url = `${this.baseUrl}/${this.apiVersion}/me/messages?access_token=${pageAccessToken}`;

    const payload = {
      recipient: { id: recipientPsid },
      messaging_type: "MESSAGE_TAG",
      tag: "POST_PURCHASE_UPDATE",
      message: { text: text.trim() },
    };

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await res.json();
    if (!res.ok) {
      throwMetaError(data, "Lỗi gửi tin cập nhật đơn hàng qua Meta Graph API");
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
      throwMetaError(data, "Lỗi gửi file đính kèm qua Meta Graph API");
    }

    return data;
  }

  /**
   * 1c. Lấy lại quyền điều khiển đoạn chat (Handover Protocol /
   * Conversation Routing).
   * Meta AI (Business Agent) trên Trang có thể đang giữ đoạn chat — chỉ
   * có MỘT ứng dụng được gửi tin trong một đoạn chat tại một thời điểm.
   * Chỉ ứng dụng mặc định của Trang (default routing app) mới được phép
   * lấy lại quyền bằng take_thread_control. Nếu Conversation Routing
   * chưa bật, Meta trả lỗi #27/2018464 cho riêng lệnh này; điều đó không
   * chứng minh ứng dụng khác đang giữ thread. Route gửi vì vậy thử gửi
   * trực tiếp trước và chỉ gọi hàm này khi Meta xác nhận thread đang bị
   * ứng dụng khác kiểm soát.
   * POST https://graph.facebook.com/v21.0/{page_id}/take_thread_control?access_token=...
   * body: { recipient: { id: <PSID> }, metadata: "omnicrm-take-control" }
   */
  async takeThreadControl(
    pageId: string,
    pageAccessToken: string,
    recipientPsid: string
  ): Promise<any> {
    const url = `${this.baseUrl}/${this.apiVersion}/${pageId}/take_thread_control?access_token=${pageAccessToken}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipient: { id: recipientPsid },
        metadata: "omnicrm-take-control",
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      // Giữ lại mã lỗi Meta (code / error_subcode) để route gửi phân biệt
      // trường hợp 2018464 (chưa phải ứng dụng mặc định) với lỗi khác.
      throwMetaError(data, "Không lấy được quyền điều khiển đoạn chat");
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
    const url = `${this.baseUrl}/${this.apiVersion}/${pageId}/subscribed_apps?subscribed_fields=messages,messaging_postbacks,message_reads,message_echoes&access_token=${pageAccessToken}`;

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
      "id,snippet,updated_time,unread_count,link,participants{id,name,email},messages.limit(25){id,message,created_time,from,attachments{id,type,mime_type,name,size,file_url,image_data,video_data,payload},sticker}";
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

  /**
   * 5b. Lấy MỘT trang hội thoại của Fanpage (dùng cho backfill 5 ngày).
   * GET https://graph.facebook.com/v21.0/{page_id}/conversations?fields=...&limit=25[&after=...]
   * Trả về { conversations, nextAfter } — nextAfter null khi hết trang.
   * Dùng cùng fields như getConversations để mergeRawConversation xử lý
   * giống hệt (kể cả hook tự tạo đơn khi gặp SĐT trong 48 giờ).
   */
  async getConversationsPage(
    pageId: string,
    pageAccessToken: string,
    limit = 25,
    after?: string | null
  ): Promise<{ conversations: any[]; nextAfter: string | null }> {
    const fields =
      "id,snippet,updated_time,unread_count,link,participants{id,name,email},messages.limit(25){id,message,created_time,from,attachments{id,type,mime_type,name,size,file_url,image_data,video_data,payload},sticker}";
    let url = `${this.baseUrl}/${this.apiVersion}/${pageId}/conversations?fields=${fields}&limit=${limit}&access_token=${pageAccessToken}`;
    if (after) url += `&after=${encodeURIComponent(after)}`;
    const res: Response = await fetch(url);
    const data: any = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Không đọc được hội thoại từ Facebook");
    }
    return {
      conversations: data.data || [],
      nextAfter: data.paging?.cursors?.after || null,
    };
  }

  /**
   * 5c. Đọc MỘT tin nhắn theo ID (dùng khi embed trong conversations không
   * có text/dính kèm — vd thong bao template SPX: edge conversations khong
   * tra payload, phai doc truc tiep node message moi lay duoc
   * attachment.payload.text).
   * GET https://graph.facebook.com/v21.0/{message-id}?fields=...
   */
  async getMessageById(messageId: string, pageAccessToken: string) {
    const fields =
      "id,message,created_time,from,attachments{id,type,mime_type,name,size,file_url,image_data,video_data,payload}";
    const url = `${this.baseUrl}/${this.apiVersion}/${encodeURIComponent(messageId)}?fields=${fields}&access_token=${pageAccessToken}`;
    const res: Response = await fetch(url);
    const data: any = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Không đọc được tin nhắn");
    }
    return data;
  }

  /**
   * 6. Lấy bài viết của Fanpage
   * GET https://graph.facebook.com/v21.0/{page_id}/posts?fields=id,message,created_time,permalink_url,full_picture,likes.summary(true),comments.summary(true)
   * Cần quyền pages_read_engagement trên Page Access Token.
   */
  async getPagePosts(pageId: string, pageAccessToken: string, limit = 50) {
    // KHÔI PHỤC 02/12 ~15:00: token Trang đổi lại lúc 14:54 đã có đủ 2 quyền
    // (kiểm chứng Graph trực tiếp: /posts kèm likes.summary(true),
    // comments.summary(true) trả HTTP 200; đọc /{post-id}/comments trả 200).
    // likes.summary(true) cần pages_read_engagement, comments.summary(true)
    // cần pages_read_user_content — thêm lại 2 trường để bảng hiện số thật.
    // Trước đây bỏ 2 trường vì token cũ thiếu quyền, cả lệnh /posts fail (#10).
    // Nâng cấp tab Bài viết 02/12: thêm from (người tạo), status_type +
    // attachments (phân loại ảnh/video). Trường "type" đã bỏ vì Meta báo
    // lỗi #12 (deprecated từ v3.3); "shares" cũng lỗi #12 nên không lấy.
    const fields = "id,message,created_time,permalink_url,full_picture,is_published,from{id,name,picture},status_type,attachments{type,media_type},likes.summary(true),comments.summary(true)";
    const url = `${this.baseUrl}/${this.apiVersion}/${pageId}/posts?fields=${fields}&limit=${limit}&access_token=${pageAccessToken}`;
    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Không đọc được bài viết từ Facebook");
    }
    return data.data || [];
  }

  /**
   * 6b. Lấy bài viết của Fanpage KÈM bài chưa đăng (dark post dùng chạy ads).
   * GET .../{page_id}/posts?include_hidden=true — bai quang cao an (dark post,
   * is_published=false, khong hien tren timeline Trang) chi lo dien qua
   * tham so nay. Cung fields nhu getPagePosts de dong bo binh luan giong
   * het bai thuong. Chi goi 1 lan moi dot dong bo binh luan.
   */
  async getPagePostsIncludingHidden(pageId: string, pageAccessToken: string, limit = 100) {
    const fields = "id,message,created_time,permalink_url,full_picture,is_published,from{id,name,picture},status_type,attachments{type,media_type},likes.summary(true),comments.summary(true)";
    const url = `${this.baseUrl}/${this.apiVersion}/${pageId}/posts?fields=${fields}&include_hidden=true&limit=${limit}&access_token=${pageAccessToken}`;
    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Không đọc được bài viết (kèm bài ẩn) từ Facebook");
    }
    return data.data || [];
  }

  /**
   * 6c. Lấy 1 bài viết/video theo ID (dung cho bai ads lay tu creative).
   * Tra null thay vi throw khi khong doc duoc (vd bai cua Trang khac) de
   * dong bo bo qua bai do thay vi dung ca dot.
   */
  async getPostById(postId: string, pageAccessToken: string) {
    const fields = "id,message,created_time,permalink_url,full_picture,is_published,from{id,name,picture},status_type,attachments{type,media_type},comments.summary(true)";
    const url = `${this.baseUrl}/${this.apiVersion}/${postId}?fields=${fields}&access_token=${pageAccessToken}`;
    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok) {
      console.error(`Không đọc được bài ${postId}:`, data.error?.message);
      return null;
    }
    return data;
  }

  /**
   * 6d. Lấy post/video ID cua cac quang cao dang ACTIVE trong 1 ad account.
   * GET /act_{ad_account_id}/ads?filtering=effective_status IN [ACTIVE],
   * fields creative{effective_object_story_id,object_story_id}.
   * CAN QUYEN ads_read tren USER token — Page Access Token KHONG co quyen
   * nay (goi bang Page token tra #200/#10). Chi dung khi da cau hinh
   * fb_ads_account_id + fb_ads_user_token (user token co ads_read) trong
   * AppConfig; chua cau hinh thi dong bo binh luan bo qua buoc nay.
   */
  async getActiveAdStoryIds(
    adAccountId: string,
    userAccessToken: string
  ): Promise<{ adId: string; adName: string; storyId: string }[]> {
    const filtering = encodeURIComponent(
      JSON.stringify([{ field: "ad.effective_status", operator: "IN", value: ["ACTIVE"] }])
    );
    const fields = "id,name,effective_status,creative{effective_object_story_id,object_story_id}";
    const url = `${this.baseUrl}/${this.apiVersion}/act_${adAccountId}/ads?fields=${fields}&filtering=${filtering}&limit=100&access_token=${encodeURIComponent(userAccessToken)}`;
    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Không đọc được danh sách quảng cáo đang chạy");
    }
    const out: { adId: string; adName: string; storyId: string }[] = [];
    for (const ad of data.data || []) {
      const storyId = ad.creative?.effective_object_story_id || ad.creative?.object_story_id;
      if (storyId) out.push({ adId: String(ad.id), adName: String(ad.name || ""), storyId: String(storyId) });
    }
    return out;
  }

  /**
   * 7. Lấy bình luận của một bài viết
   * GET https://graph.facebook.com/v21.0/{post_id}/comments?fields=id,from{id,name,picture},message,created_time,like_count,comment_count,is_hidden,parent&order=reverse_chronological
   * Cần quyền pages_read_user_content trên Page Access Token.
   */
  async getPostComments(postId: string, pageAccessToken: string, limit = 50, includeReplies = false) {
    const fields = "id,from{id,name,picture},message,created_time,like_count,comment_count,is_hidden,parent";
    // filter=stream tra ca binh luan tra loi (reply) long nhau; mac dinh chi
    // tra binh luan goc. Hop thu can ca reply cua Trang nen dung stream.
    const filter = includeReplies ? "&filter=stream" : "";
    const url = `${this.baseUrl}/${this.apiVersion}/${postId}/comments?fields=${fields}${filter}&order=reverse_chronological&limit=${limit}&access_token=${pageAccessToken}`;
    const res: Response = await fetch(url);
    const data: any = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Không đọc được bình luận từ Facebook");
    }
    return data.data || [];
  }

  /**
   * 7b. Lấy toàn bộ bình luận của một bài viết (theo phân trang, tối đa max).
   * Dùng cho các thao tác hàng loạt: ẩn tất cả, ẩn bình luận có SĐT, tải xuống.
   */
  async getAllPostComments(postId: string, pageAccessToken: string, max = 500) {
    const fields = "id,from{id,name,picture},message,created_time,like_count,comment_count,is_hidden,parent";
    const all: any[] = [];
    let nextUrl: string | null = `${this.baseUrl}/${this.apiVersion}/${postId}/comments?fields=${fields}&order=reverse_chronological&limit=100&access_token=${pageAccessToken}`;
    while (nextUrl && all.length < max) {
      const res: Response = await fetch(nextUrl);
      const data: any = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || "Không đọc được bình luận từ Facebook");
      }
      const batch = data.data || [];
      if (batch.length === 0) break;
      all.push(...batch);
      nextUrl = data.paging?.next || null;
    }
    return all.slice(0, max);
  }

  /**
   * 8. Ẩn / hiện bình luận
   * POST https://graph.facebook.com/v21.0/{comment_id}?is_hidden=true|false
   */
  async setCommentHidden(commentId: string, pageAccessToken: string, hidden: boolean) {
    const url = `${this.baseUrl}/${this.apiVersion}/${commentId}?is_hidden=${hidden}&access_token=${pageAccessToken}`;
    const res = await fetch(url, { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Không ẩn/hiện được bình luận");
    }
    return data;
  }

  /**
   * 9. Thích bình luận
   * POST https://graph.facebook.com/v21.0/{comment_id}/likes
   */
  async likeComment(commentId: string, pageAccessToken: string) {
    const url = `${this.baseUrl}/${this.apiVersion}/${commentId}/likes?access_token=${pageAccessToken}`;
    const res = await fetch(url, { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Không thích được bình luận");
    }
    return data;
  }

  /**
   * 10. Trả lời một bình luận
   * POST https://graph.facebook.com/v21.0/{comment_id}/comments?message=...
   */
  async replyToComment(commentId: string, pageAccessToken: string, message: string) {
    const url = `${this.baseUrl}/${this.apiVersion}/${commentId}/comments?access_token=${pageAccessToken}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: message.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Không trả lời được bình luận");
    }
    return data;
  }

  /**
   * 11. Bình luận lên bài viết
   * POST https://graph.facebook.com/v21.0/{post_id}/comments?message=...
   */
  async commentOnPost(postId: string, pageAccessToken: string, message: string) {
    const url = `${this.baseUrl}/${this.apiVersion}/${postId}/comments?access_token=${pageAccessToken}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: message.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Không bình luận được lên bài viết");
    }
    return data;
  }
}

export const metaClient = new MetaFacebookClient();
