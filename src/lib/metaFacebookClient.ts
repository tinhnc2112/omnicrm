/**
 * Meta Facebook Graph API Client v21.0
 * Kết nối trực tiếp chính chủ Meta (Facebook), độc lập 100%, không qua trung gian.
 */

import {
  buildSubscribedFields,
  collectPaginated,
  dedupeComments,
  mapAdToStory,
  normalizeAdAccountId,
  shouldIncludeAd,
} from "./facebookAdsLogic.js";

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

  // Graph GET with the token in the Authorization header (never in the
  // URL, so it cannot leak into logs). Throws MetaApiError with the
  // Meta error code preserved for caller-side classification.
  private async graphGet(path: string, token: string, params: Record<string, string> = {}) {
    const url = new URL(`${this.baseUrl}/${this.apiVersion}/${path.replace(/^\//, "")}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      throwMetaError(data, `Meta Graph lỗi ${res.status}`);
    }
    return data;
  }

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
  async subscribePageToWebhookDetailed(pageId: string, pageAccessToken: string) {
    // Read current subscriptions first so adding `feed` (comment events)
    // never drops fields the Page already has (messages, reads, echoes).
    let existingFields: string[] = [];
    try {
      const current = await this.graphGet(`${pageId}/subscribed_apps`, pageAccessToken);
      for (const app of current.data || []) {
        for (const field of app.subscribed_fields || []) existingFields.push(String(field));
      }
    } catch {
      // Read failure: fall back to the full required set below, which
      // still preserves every Messenger field this app depends on.
    }
    const fields = buildSubscribedFields(existingFields);
    const url = new URL(`${this.baseUrl}/${this.apiVersion}/${pageId}/subscribed_apps`);
    url.searchParams.set("subscribed_fields", fields.join(","));
    const res = await fetch(url.toString(), {
      method: "POST",
      headers: { Authorization: `Bearer ${pageAccessToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      throwMetaError(data, "Lỗi đăng ký Webhook với Fanpage");
    }
    return {
      success: data.success === true,
      subscribedFields: fields,
      previousFields: [...new Set(existingFields)],
    };
  }

  async subscribePageToWebhook(pageId: string, pageAccessToken: string) {
    const result = await this.subscribePageToWebhookDetailed(pageId, pageAccessToken);
    return result.success;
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
        const res: Response = await fetch(nextUrl, { signal: AbortSignal.timeout(20000) });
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
    const res: Response = await fetch(url, { signal: AbortSignal.timeout(20000) });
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
    const res: Response = await fetch(url, { signal: AbortSignal.timeout(10000) });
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
  private async graphGetPostEdge(
    path: string,
    pageAccessToken: string,
    params: Record<string, string> = {}
  ) {
    const richFields =
      "id,message,created_time,permalink_url,full_picture,is_published,promotable_id,from{id,name,picture},status_type,attachments{type,media_type},comments.summary(true)";
    try {
      return await this.graphGet(path, pageAccessToken, { fields: richFields, ...params });
    } catch (err: any) {
      // Some Page edges reject promotable/object fields. Retry once with
      // the established post fields; comments.summary remains present so
      // manual sync can still seal total_count correctly.
      if (err?.metaCode !== 100) throw err;
      const fields =
        "id,message,created_time,permalink_url,full_picture,is_published,from{id,name,picture},status_type,attachments{type,media_type},comments.summary(true)";
      return this.graphGet(path, pageAccessToken, { fields, ...params });
    }
  }

  /**
   * Page-first comment discovery. Ads may be run by another ad account;
   * the resulting post still belongs to this Page. Try each Page edge
   * independently and return per-edge errors instead of failing sync.
   */
  async getPageCommentDiscovery(pageId: string, pageAccessToken: string) {
    const specs: Array<{ edge: string; params: Record<string, string>; max: number }> = [
      { edge: "ads_posts", params: {}, max: 100 },
      { edge: "feed", params: {}, max: 100 },
      { edge: "published_posts", params: {}, max: 50 },
      { edge: "posts", params: { include_hidden: "true" }, max: 500 },
    ];
    const entries: Array<{ post: any; edge: string }> = [];
    const edgeStats: Array<{ edge: string; count: number; error?: string }> = [];
    for (const spec of specs) {
      try {
        const collected = await collectPaginated(
          (after: string | undefined) =>
            this.graphGetPostEdge(`${pageId}/${spec.edge}`, pageAccessToken, {
              ...spec.params,
              limit: "100",
              ...(after ? { after } : {}),
            }),
          { maxItems: spec.max, maxPages: spec.edge === "posts" ? 10 : 2 }
        );
        const posts = collected.items.slice(0, spec.max);
        edgeStats.push({ edge: spec.edge, count: posts.length });
        for (const post of posts) entries.push({ post, edge: spec.edge });
      } catch (err: any) {
        edgeStats.push({
          edge: spec.edge,
          count: 0,
          error: `${err?.metaCode ? `#${err.metaCode} ` : ""}${err?.message || err}`,
        });
      }
    }
    return { entries, edgeStats };
  }

  async getCommentById(commentId: string, pageAccessToken: string) {
    const fields =
      "id,from{id,name,picture},message,created_time,like_count,comment_count,is_hidden,parent";
    return this.graphGet(encodeURIComponent(commentId), pageAccessToken, { fields });
  }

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
    const max = Math.max(limit, 500);
    const all: any[] = [];
    let after: string | undefined;
    for (let page = 0; page < 10; page++) {
      const data = await this.graphGet(`${pageId}/posts`, pageAccessToken, {
        fields,
        include_hidden: "true",
        limit: "100",
        ...(after ? { after } : {}),
      });
      const batch = data.data || [];
      all.push(...batch);
      after = data.paging?.cursors?.after;
      if (!after || batch.length === 0 || all.length >= max) break;
    }
    return all.slice(0, max);
  }

  /**
   * 6c. Lấy 1 bài viết/video theo ID (dung cho bai ads lay tu creative).
   * Tra null thay vi throw khi khong doc duoc (vd bai cua Trang khac) de
   * dong bo bo qua bai do thay vi dung ca dot.
   */
  async getPostById(postId: string, pageAccessToken: string) {
    try {
      return await this.getPostByIdDetailed(postId, pageAccessToken);
    } catch (err: any) {
      console.error(`Không đọc được bài ${postId}:`, err?.message || err);
      return null;
    }
  }

  async getPostByIdDetailed(postId: string, pageAccessToken: string) {
    return this.graphGetPostEdge(encodeURIComponent(postId), pageAccessToken);
  }

  /**
   * 6d. Liệt kê quảng cáo của MỘT ad account (phân trang đầy đủ).
   * Lấy ACTIVE + quảng cáo vừa tạm dừng (30 ngày) để bình luận muộn
   * không mất, nhưng không quét toàn bộ lịch sử. CAN user token co
   * ads_read — Page token khong dung duoc. Tra ve ca co truncated khi
   * cham tran an toan de noi goi bao ro thay vi im lang thieu du lieu.
   */
  async getAdsForAccount(
    adAccountId: string,
    userAccessToken: string,
    maxAds = 1000
  ): Promise<{ ads: any[]; stories: any[]; truncated: boolean; scanned: number }> {
    const accountId = normalizeAdAccountId(adAccountId);
    const filtering = JSON.stringify([
      {
        field: "ad.effective_status",
        operator: "IN",
        value: [
          "ACTIVE",
          "PAUSED",
          "CAMPAIGN_PAUSED",
          "ADSET_PAUSED",
          "IN_PROCESS",
          "WITH_ISSUES",
        ],
      },
    ]);
    const fields =
      "id,name,effective_status,updated_time,campaign{id,name},adset{id,name},creative{effective_object_story_id,object_story_id,object_story_spec{page_id}}";
    const { items: ads, truncated } = await collectPaginated(
      (after: string | undefined) =>
        this.graphGet(`act_${accountId}/ads`, userAccessToken, {
          fields,
          filtering,
          limit: "100",
          ...(after ? { after } : {}),
        }),
      { maxItems: maxAds, maxPages: 50 }
    );
    const now = Date.now();
    const included = ads.filter((ad) => shouldIncludeAd(ad, now));
    const stories = included
      .map((ad) => mapAdToStory(ad, accountId))
      .filter(Boolean);
    return { ads: included, stories, truncated, scanned: ads.length };
  }

  /** Backward-compatible wrapper (single account, story list only). */
  async getActiveAdStoryIds(
    adAccountId: string,
    userAccessToken: string
  ): Promise<{ adId: string; adName: string; storyId: string }[]> {
    const { stories } = await this.getAdsForAccount(adAccountId, userAccessToken);
    return stories.map((s: any) => ({
      adId: s.adId,
      adName: s.adName,
      storyId: s.storyId,
    }));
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
   * 7b. Lấy toàn bộ bình luận + trả lời (filter=stream, phân trang).
   * Ban detailed tra them co truncated khi cham tran max ma Meta van
   * con trang tiep — noi goi KHONG duoc niem phong total_count luc do.
   */
  async getAllPostCommentsDetailed(postId: string, pageAccessToken: string, max = 500) {
    const fields = "id,from{id,name,picture},message,created_time,like_count,comment_count,is_hidden,parent";
    const collected = await collectPaginated(
      (after: string | undefined) =>
        this.graphGet(`${encodeURIComponent(postId)}/comments`, pageAccessToken, {
          fields,
          filter: "stream",
          order: "reverse_chronological",
          limit: "100",
          ...(after ? { after } : {}),
        }),
      { maxItems: max, maxPages: 50 }
    );
    const all = collected.items;
    let truncated = collected.truncated;
    const comments = dedupeComments(all).slice(0, max);
    if (all.length > max) truncated = true;
    return { comments, truncated, fetched: comments.length };
  }

  async getAllPostComments(postId: string, pageAccessToken: string, max = 500) {
    const { comments } = await this.getAllPostCommentsDetailed(postId, pageAccessToken, max);
    return comments;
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
