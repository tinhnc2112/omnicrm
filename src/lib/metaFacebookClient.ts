/**
 * Meta Facebook Graph API Client v21.0
 * Kết nối trực tiếp chính chủ Meta (Facebook), độc lập 100%, không qua trung gian.
 */

import {
  buildSubscribedFields,
  sanitizeMetaError,
  collectPaginated,
  dedupeComments,
  mapAdToStory,
  normalizeAdAccountId,
  shouldIncludeAd,
} from "./facebookAdsLogic.js";
import { buildMessengerMessagePayload } from "./humanAgentLogic";

export interface MetaSendResponse {
  recipient_id: string;
  message_id: string;
}

export class MetaApiError extends Error {
  metaCode?: number;
  metaSubcode?: number;
  // True when the request may already have been processed by Meta
  // (timeout / network failure / 5xx without a Meta error body after a
  // mutating request was sent). Callers must not blindly retry a send
  // whose outcome is uncertain, or the customer may get it twice.
  uncertain?: boolean;
  code?: string;
  constructor(
    message: string,
    metaCode?: number,
    metaSubcode?: number,
    opts?: { uncertain?: boolean; code?: string }
  ) {
    super(message);
    this.name = "MetaApiError";
    this.metaCode = metaCode;
    this.metaSubcode = metaSubcode;
    this.uncertain = opts?.uncertain;
    this.code = opts?.code;
  }
}

function throwMetaError(data: any, fallback: string, token?: string): never {
  throw new MetaApiError(
    sanitizeMetaError(data?.error?.message || fallback, token ? [token] : []),
    data?.error?.code,
    data?.error?.error_subcode
  );
}

export function isMetaUncertainOutcome(error: unknown): boolean {
  return Boolean((error as { uncertain?: boolean } | null)?.uncertain);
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

  // Every Graph request: token in the Authorization header (never in
  // the URL, so it cannot leak into logs), a hard timeout, and error
  // messages scrubbed of the token. A timeout/network failure or a
  // 5xx without a Meta error body on a MUTATING request is reported
  // as uncertain (Meta may already have processed it); an explicit
  // Meta error response is a definite rejection.
  private async graphRequest(
    path: string,
    token: string,
    opts: {
      method?: string;
      params?: Record<string, string>;
      body?: unknown;
      timeoutMs?: number;
      mutating?: boolean;
      fallbackError?: string;
    } = {}
  ) {
    const url = new URL(`${this.baseUrl}/${this.apiVersion}/${path.replace(/^\//, "")}`);
    for (const [k, v] of Object.entries(opts.params || {})) url.searchParams.set(k, v);
    let res: Response;
    try {
      res = await fetch(url.toString(), {
        method: opts.method || "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 15000),
      });
    } catch (e: any) {
      const timedOut = e?.name === "TimeoutError" || e?.name === "AbortError";
      throw new MetaApiError(
        sanitizeMetaError(
          opts.mutating
            ? `Chưa rõ Meta đã xử lý yêu cầu hay chưa (${timedOut ? "hết thời gian chờ" : "lỗi mạng"} sau khi đã gửi). Kiểm tra lại trên Facebook trước khi gửi lại để tránh trùng.`
            : `Không gọi được Meta Graph (${timedOut ? "hết thời gian chờ" : "lỗi mạng"}).`,
          [token]
        ),
        undefined,
        undefined,
        {
          uncertain: Boolean(opts.mutating),
          code: opts.mutating ? "META_OUTCOME_UNKNOWN" : "META_NETWORK_ERROR",
        }
      );
    }
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      if (opts.mutating && res.status >= 500 && !data?.error) {
        throw new MetaApiError(
          `Chưa rõ Meta đã xử lý yêu cầu hay chưa (Meta trả HTTP ${res.status} không kèm lỗi rõ ràng). Kiểm tra lại trên Facebook trước khi gửi lại để tránh trùng.`,
          undefined,
          undefined,
          { uncertain: true, code: "META_OUTCOME_UNKNOWN" }
        );
      }
      throwMetaError(data, opts.fallbackError || `Meta Graph lỗi ${res.status}`, token);
    }
    if (data?.success === false) {
      throw new MetaApiError(
        sanitizeMetaError(opts.fallbackError || "Meta từ chối yêu cầu.", [token])
      );
    }
    return data;
  }

  private async graphGet(
    path: string,
    token: string,
    params: Record<string, string> = {},
    timeoutMs?: number
  ) {
    return this.graphRequest(path, token, { params, timeoutMs });
  }

  // Send one Messenger message and require Meta's message_id as proof.
  // A 200 without message_id is an uncertain outcome, not a success.
  private async sendGraphMessage(
    pageAccessToken: string,
    payload: unknown,
    fallbackError: string
  ): Promise<MetaSendResponse> {
    const data = await this.graphRequest("me/messages", pageAccessToken, {
      method: "POST",
      body: payload,
      mutating: true,
      fallbackError,
    });
    if (!data?.message_id) {
      throw new MetaApiError(
        "Meta không trả về mã tin nhắn nên chưa rõ tin đã gửi hay chưa. Kiểm tra lại đoạn chat trước khi gửi lại để tránh trùng.",
        undefined,
        undefined,
        { uncertain: true, code: "META_OUTCOME_UNKNOWN" }
      );
    }
    return data;
  }

  /**
   * 1. Gửi tin nhắn văn bản trực tiếp đến Messenger của khách
   * POST https://graph.facebook.com/v21.0/me/messages (token ở header Authorization)
   */
  async sendMessage(
    pageAccessToken: string,
    recipientPsid: string,
    text: string,
    replyToMid?: string
  ): Promise<MetaSendResponse> {
    return this.sendGraphMessage(
      pageAccessToken,
      buildMessengerMessagePayload({
        recipientPsid,
        mode: "RESPONSE",
        replyToMid,
        message: { text: text.trim() },
      }),
      "Lỗi gửi tin nhắn qua Meta Graph API"
    );
  }

  /**
   * 1a. Nhân viên tự soạn/gửi tay khi khách đã nhắn quá 24 giờ nhưng
   * chưa quá 7 ngày. Route phía server là nơi kiểm tra phiên nhân viên,
   * mốc tin cuối của khách và xác nhận gửi tay trước khi gọi hàm này.
   * App phải được Meta duyệt quyền human_agent + Business Verification;
   * chưa duyệt thì Meta sẽ từ chối. Không dùng cho AI/bot/tự động/
   * quảng cáo/báo giá hàng loạt.
   */
  async sendHumanAgentMessage(
    pageAccessToken: string,
    recipientPsid: string,
    text: string,
    replyToMid?: string
  ): Promise<MetaSendResponse> {
    return this.sendGraphMessage(
      pageAccessToken,
      buildMessengerMessagePayload({
        recipientPsid,
        mode: "HUMAN_AGENT",
        replyToMid,
        message: { text: text.trim() },
      }),
      "Lỗi gửi tin Human Agent qua Meta Graph API"
    );
  }

  /**
   * 1b. Gửi file đính kèm / hình ảnh qua Messenger
   */
  async sendAttachment(
    pageAccessToken: string,
    recipientPsid: string,
    type: "image" | "file" | "video" | "audio",
    url: string,
    replyToMid?: string,
    options?: { humanAgent?: boolean }
  ): Promise<MetaSendResponse> {
    return this.sendGraphMessage(
      pageAccessToken,
      buildMessengerMessagePayload({
        recipientPsid,
        mode: options?.humanAgent ? "HUMAN_AGENT" : "RESPONSE",
        replyToMid,
        message: {
          attachment: {
            type,
            payload: {
              url,
              is_reusable: true,
            },
          },
        },
      }),
      options?.humanAgent
        ? "Lỗi gửi file đính kèm Human Agent qua Meta Graph API"
        : "Lỗi gửi file đính kèm qua Meta Graph API"
    );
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
   * POST https://graph.facebook.com/v21.0/{page_id}/take_thread_control (token ở header Authorization)
   * body: { recipient: { id: <PSID> }, metadata: "omnicrm-take-control" }
   */
  async takeThreadControl(
    pageId: string,
    pageAccessToken: string,
    recipientPsid: string
  ): Promise<any> {
    // Giữ lại mã lỗi Meta (code / error_subcode) để route gửi phân biệt
    // trường hợp 2018464 (chưa phải ứng dụng mặc định) với lỗi khác.
    const data = await this.graphRequest(
      `${pageId}/take_thread_control`,
      pageAccessToken,
      {
        method: "POST",
        body: {
          recipient: { id: recipientPsid },
          metadata: "omnicrm-take-control",
        },
        mutating: true,
        fallbackError: "Không lấy được quyền điều khiển đoạn chat",
      }
    );
    if (data?.success !== true) {
      throw new MetaApiError(
        "Meta không xác nhận đã lấy được quyền điều khiển đoạn chat nên chưa rõ kết quả.",
        undefined,
        undefined,
        { uncertain: true, code: "META_OUTCOME_UNKNOWN" }
      );
    }
    return data;
  }

  /**
   * 2. Lấy thông tin Fanpage từ Page Access Token
   * GET https://graph.facebook.com/v21.0/me?fields=id,name,picture (token ở header Authorization)
   */
  async getPageProfile(pageAccessToken: string): Promise<MetaPageProfile> {
    return this.graphRequest("me", pageAccessToken, {
      params: { fields: "id,name,picture.type(large)" },
      fallbackError: "Token Facebook không hợp lệ hoặc đã hết hạn",
    });
  }

  /**
   * 3. Lấy tên và avatar của khách hàng từ Facebook PSID
   * GET https://graph.facebook.com/v21.0/{PSID}?fields=id,name,profile_pic (token ở header Authorization)
   */
  async getUserProfile(userPsid: string, pageAccessToken: string) {
    try {
      return await this.graphGet(encodeURIComponent(userPsid), pageAccessToken, {
        fields: "id,name,first_name,last_name,profile_pic",
      });
    } catch {
      // Khong lay duoc ten (vd app chua co Business Asset User Profile
      // Access) thi tra name=null. Tuyet doi khong tra placeholder nhu
      // mot ten that: noi goi se luu thang vao ho so khach.
      return { id: userPsid, name: null, profile_pic: null };
    }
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
    const data = await this.graphRequest(`${pageId}/subscribed_apps`, pageAccessToken, {
      method: "POST",
      params: { subscribed_fields: fields.join(",") },
      mutating: true,
      fallbackError: "Lỗi đăng ký Webhook với Fanpage",
    });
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
      "id,snippet,updated_time,unread_count,link,participants{id,name,email},messages.limit(25){id,message,created_time,from,reply_to,attachments{id,type,mime_type,name,size,file_url,image_data,video_data,payload},sticker}";
    const batchLimit = Math.min(maxConversations, 50);
    // Page by cursor only: paging.next embeds the token in its URL, so
    // it is never followed as-is.
    let after: string | null = null;
    let firstPage = true;
    while ((firstPage || after) && allConversations.length < maxConversations) {
      firstPage = false;
      try {
        const data: any = await this.graphGet(
          `${pageId}/conversations`,
          pageAccessToken,
          {
            fields,
            limit: String(batchLimit),
            ...(after ? { after } : {}),
          },
          20000
        );
        const batch = data.data || [];
        if (batch.length === 0) break;
        allConversations.push(...batch);
        after = data.paging?.cursors?.after || null;
        if (!data.paging?.next) break;
      } catch (e: any) {
        console.error(
          "Lỗi gọi Facebook Graph API khi phân trang:",
          sanitizeMetaError(e, [pageAccessToken])
        );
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
      "id,snippet,updated_time,unread_count,link,participants{id,name,email},messages.limit(25){id,message,created_time,from,reply_to,attachments{id,type,mime_type,name,size,file_url,image_data,video_data,payload},sticker}";
    const data: any = await this.graphRequest(
      `${pageId}/conversations`,
      pageAccessToken,
      {
        params: {
          fields,
          limit: String(limit),
          ...(after ? { after } : {}),
        },
        timeoutMs: 20000,
        fallbackError: "Không đọc được hội thoại từ Facebook",
      }
    );
    return {
      conversations: data.data || [],
      nextAfter: data.paging?.cursors?.after || null,
    };
  }

  /**
   * Doc nhe ban do thread -> PSID cua cac hoi thoai gan nhat, chi de
   * khop avatar Extension cho khach moi qua webhook (chua co fbThreadUrl
   * trong DB). Khong keo tin nhan, khong phai dong bo nen.
   */
  async getConversationThreadMap(
    pageId: string,
    pageAccessToken: string,
    limit = 100
  ): Promise<Array<{ threadId: string; psid: string; link: string }>> {
    const data: any = await this.graphRequest(`${pageId}/conversations`, pageAccessToken, {
      params: {
        fields: "id,link,participants{id,name}",
        limit: String(Math.min(Math.max(limit, 1), 100)),
      },
      timeoutMs: 15000,
      fallbackError: "Không đọc được danh sách hội thoại từ Facebook",
    });
    const rows: Array<{ threadId: string; psid: string; link: string }> = [];
    for (const raw of data.data || []) {
      const link = typeof raw?.link === "string" ? raw.link : "";
      const threadId = link.match(/\/inbox\/(\d+)(?:[/?#]|$)/)?.[1];
      const participant = (raw?.participants?.data || []).find(
        (p: any) => p?.id && String(p.id) !== String(pageId)
      );
      if (threadId && participant?.id) {
        rows.push({ threadId, psid: String(participant.id), link });
      }
    }
    return rows;
  }

  /**
   * 5c. Đọc MỘT tin nhắn theo ID (dùng khi embed trong conversations không
   * có text/dính kèm — vd thong bao template SPX: edge conversations khong
   * tra payload, phai doc truc tiep node message moi lay duoc
   * attachment.payload.text).
   * GET https://graph.facebook.com/v21.0/{message-id}?fields=...
   */
  /**
   * 5d. Doc hoi thoai cua MOT khach theo PSID, kem toi da `messageLimit`
   * tin moi nhat. Dung de doi chieu/keo bu khi tin khach nam ngoai cua
   * so 25 tin nhung trong danh sach hoi thoai.
   * GET /{page_id}/conversations?user_id={psid}&fields=...messages.limit(N){...}
   */
  async getConversationByUserId(
    pageId: string,
    pageAccessToken: string,
    psid: string,
    messageLimit = 100
  ) {
    const fields =
      `id,snippet,updated_time,unread_count,link,participants{id,name,email},messages.limit(${messageLimit}){id,message,created_time,from,reply_to,attachments{id,type,mime_type,name,size,file_url,image_data,video_data,payload},sticker}`;
    const data: any = await this.graphRequest(`${pageId}/conversations`, pageAccessToken, {
      params: { user_id: psid, fields },
      timeoutMs: 20000,
      fallbackError: "Không đọc được hội thoại của khách từ Facebook",
    });
    return (data.data || [])[0] || null;
  }

  /**
   * 5e. Doc MOT trang tin cu hon cua mot hoi thoai (phan trang bang
   * cursor after). Dung khi cua so 25 tin nhung chua cham toi tin da co
   * trong DB — tuc la co khoang trong tin nhan o giua.
   * GET /{thread_id}/messages?fields=...&limit=25[&after=...]
   */
  async getConversationMessagesPage(
    threadId: string,
    pageAccessToken: string,
    limit = 25,
    after?: string | null
  ): Promise<{ messages: any[]; nextAfter: string | null }> {
    const fields =
      "id,message,created_time,from,reply_to,attachments{id,type,mime_type,name,size,file_url,image_data,video_data,payload},sticker";
    const data: any = await this.graphRequest(
      `${encodeURIComponent(threadId)}/messages`,
      pageAccessToken,
      {
        params: {
          fields,
          limit: String(limit),
          ...(after ? { after } : {}),
        },
        timeoutMs: 20000,
        fallbackError: "Không đọc được tin nhắn cũ từ Facebook",
      }
    );
    return {
      messages: data.data || [],
      nextAfter: data.paging?.cursors?.after || null,
    };
  }

  async getMessageById(messageId: string, pageAccessToken: string) {
    const fields =
      "id,message,created_time,from,reply_to,attachments{id,type,mime_type,name,size,file_url,image_data,video_data,payload}";
    return this.graphRequest(encodeURIComponent(messageId), pageAccessToken, {
      params: { fields },
      timeoutMs: 10000,
      fallbackError: "Không đọc được tin nhắn",
    });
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
          error: `${err?.metaCode ? `#${err.metaCode} ` : ""}${sanitizeMetaError(err, [pageAccessToken])}`,
        });
      }
    }
    return { entries, edgeStats };
  }

  async getCommentById(commentId: string, pageAccessToken: string) {
    const fields =
      "id,from{id,name,picture},message,created_time,like_count,comment_count,is_hidden,parent,can_reply_privately";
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
    const data = await this.graphRequest(`${pageId}/posts`, pageAccessToken, {
      params: { fields, limit: String(limit) },
      fallbackError: "Không đọc được bài viết từ Facebook",
    });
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
      console.error(`Không đọc được bài ${postId}:`, sanitizeMetaError(err, [pageAccessToken]));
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
   * GET https://graph.facebook.com/v21.0/{post_id}/comments?fields=id,from{id,name,picture},message,created_time,like_count,comment_count,is_hidden,parent,can_reply_privately&order=reverse_chronological
   * Cần quyền pages_read_user_content trên Page Access Token.
   */
  async getPostComments(postId: string, pageAccessToken: string, limit = 50, includeReplies = false) {
    const fields = "id,from{id,name,picture},message,created_time,like_count,comment_count,is_hidden,parent,can_reply_privately";
    // filter=stream tra ca binh luan tra loi (reply) long nhau; mac dinh chi
    // tra binh luan goc. Hop thu can ca reply cua Trang nen dung stream.
    const data = await this.graphRequest(
      `${encodeURIComponent(postId)}/comments`,
      pageAccessToken,
      {
        params: {
          fields,
          ...(includeReplies ? { filter: "stream" } : {}),
          order: "reverse_chronological",
          limit: String(limit),
        },
        fallbackError: "Không đọc được bình luận từ Facebook",
      }
    );
    return data.data || [];
  }

  /**
   * 7b. Lấy toàn bộ bình luận + trả lời (filter=stream, phân trang).
   * Ban detailed tra them co truncated khi cham tran max ma Meta van
   * con trang tiep — noi goi KHONG duoc niem phong total_count luc do.
   */
  async getAllPostCommentsDetailed(postId: string, pageAccessToken: string, max = 500) {
    const fields = "id,from{id,name,picture},message,created_time,like_count,comment_count,is_hidden,parent,can_reply_privately";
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
    const data = await this.graphRequest(
      encodeURIComponent(commentId),
      pageAccessToken,
      {
        method: "POST",
        params: { is_hidden: String(hidden) },
        mutating: true,
        fallbackError: "Không ẩn/hiện được bình luận",
      }
    );
    if (data?.success !== true) {
      throw new MetaApiError(
        "Meta không xác nhận đã ẩn/hiện bình luận nên chưa rõ kết quả.",
        undefined,
        undefined,
        { uncertain: true, code: "META_OUTCOME_UNKNOWN" }
      );
    }
    return data;
  }

  /**
   * 9. Thích bình luận
   * POST https://graph.facebook.com/v21.0/{comment_id}/likes
   */
  async likeComment(commentId: string, pageAccessToken: string) {
    const data = await this.graphRequest(
      `${encodeURIComponent(commentId)}/likes`,
      pageAccessToken,
      {
        method: "POST",
        mutating: true,
        fallbackError: "Không thích được bình luận",
      }
    );
    if (data?.success !== true) {
      throw new MetaApiError(
        "Meta không xác nhận đã thích bình luận nên chưa rõ kết quả.",
        undefined,
        undefined,
        { uncertain: true, code: "META_OUTCOME_UNKNOWN" }
      );
    }
    return data;
  }

  /**
   * 10. Trả lời một bình luận
   * POST https://graph.facebook.com/v21.0/{comment_id}/comments?message=...
   */
  async replyToComment(commentId: string, pageAccessToken: string, message: string) {
    const data = await this.graphRequest(`${encodeURIComponent(commentId)}/comments`, pageAccessToken, {
      method: "POST",
      body: { message: message.trim() },
      mutating: true,
      fallbackError: "Không trả lời được bình luận",
    });
    if (!data?.id) {
      throw new MetaApiError(
        "Meta không trả về mã bình luận nên chưa rõ bình luận đã đăng hay chưa. Kiểm tra lại bài viết trước khi đăng lại để tránh trùng.",
        undefined,
        undefined,
        { uncertain: true, code: "META_OUTCOME_UNKNOWN" }
      );
    }
    return data;
  }

  /** Private reply: one Messenger message to the commenter, within 7 days. */
  async privateReplyToComment(pageId: string, commentId: string, pageAccessToken: string, message: string) {
    const data = await this.graphRequest(`${encodeURIComponent(pageId)}/messages`, pageAccessToken, {
      method: "POST",
      body: {
        recipient: { comment_id: commentId },
        messaging_type: "RESPONSE",
        message: { text: message.trim() },
      },
      mutating: true,
      fallbackError: "Không nhắn riêng được cho khách bình luận",
    });
    if (!data?.message_id) {
      throw new MetaApiError(
        "Meta không trả về mã tin nhắn riêng nên chưa rõ tin đã gửi hay chưa. Kiểm tra Messenger trước khi gửi lại để tránh trùng.",
        undefined,
        undefined,
        { uncertain: true, code: "META_OUTCOME_UNKNOWN" }
      );
    }
    return data;
  }

  /**
   * 11. Bình luận lên bài viết
   * POST https://graph.facebook.com/v21.0/{post_id}/comments?message=...
   */
  async commentOnPost(postId: string, pageAccessToken: string, message: string) {
    const data = await this.graphRequest(`${encodeURIComponent(postId)}/comments`, pageAccessToken, {
      method: "POST",
      body: { message: message.trim() },
      mutating: true,
      fallbackError: "Không bình luận được lên bài viết",
    });
    if (!data?.id) {
      throw new MetaApiError(
        "Meta không trả về mã bình luận nên chưa rõ bình luận đã đăng hay chưa. Kiểm tra lại bài viết trước khi đăng lại để tránh trùng.",
        undefined,
        undefined,
        { uncertain: true, code: "META_OUTCOME_UNKNOWN" }
      );
    }
    return data;
  }
}

export const metaClient = new MetaFacebookClient();
