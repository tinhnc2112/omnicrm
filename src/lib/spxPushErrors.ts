// Classification for SPX push failures. The UI must tell the shop
// whether to fix order data, fix configuration, retry an app/SPX
// failure, or reconcile an uncertain outcome before creating again.
export type SpxPushErrorCategory = "DATA" | "APP" | "SPX" | "CONFIG" | "UNCERTAIN";

export interface ClassifiedSpxPushError {
  category: SpxPushErrorCategory;
  code: string;
  retcode?: number;
  retryable: boolean;
  userAction: string;
  status: number;
  message: string;
  uncertain: boolean;
  step?: string;
}

export const SPX_STEP_LABELS: Record<string, string> = {
  "resolve-address": "phân giải địa chỉ/mã tuyến",
  "check-fee": "kiểm tra phí/mã giảm (batch_check)",
  create: "gửi yêu cầu tạo vận đơn",
  verify: "đọc lại vận đơn để đối chiếu",
  reconcile: "đối chiếu danh sách SPX",
  validate: "kiểm tra dữ kiện đơn",
};

export const SPX_COD_MAX_AMOUNT = 20_000_000;

export function validateSpxCodAmount(
  codAmount: unknown,
  totalAmount?: unknown
): string | null {
  const cod = Number(codAmount || 0);
  if (!Number.isFinite(cod) || cod < 0 || !Number.isInteger(cod)) {
    return "Số tiền thu hộ COD không hợp lệ. Kiểm tra lại tiền hàng, chuyển khoản và tổng đơn rồi đẩy lại.";
  }
  if (cod > SPX_COD_MAX_AMOUNT) {
    return `Số tiền thu hộ COD ${cod.toLocaleString("vi-VN")}đ vượt giới hạn SPX ${SPX_COD_MAX_AMOUNT.toLocaleString("vi-VN")}đ. Kiểm tra lại đơn trước khi đẩy.`;
  }
  const total = Number(totalAmount || 0);
  if (total > 0 && cod > total) {
    return `Số tiền thu hộ COD ${cod.toLocaleString("vi-VN")}đ lớn hơn tổng đơn ${total.toLocaleString("vi-VN")}đ. Kiểm tra lại chuyển khoản/tổng đơn rồi đẩy lại.`;
  }
  return null;
}

export function scrubSpxPushMessage(message: string): string {
  let out = String(message || "");
  // Phone numbers in any common VN format.
  out = out.replace(
    /(?:\+84|0084|84|0)(?:[\s.-]?\d){9}\b/g,
    "[số điện thoại]"
  );
  // Quoted house/street detail. Ward/province names in quotes are kept
  // because they are the useful routing evidence.
  out = out.replace(
    /"([^"]*(?:Số nhà|Số|Ấp|Thôn|Xóm|Đường|Ngõ|Ngách|Hẻm|Khu phố|Tổ)\b[^"]*)"/gi,
    '"[địa chỉ chi tiết]"'
  );
  out = out.replace(/Cookie:\s*[^\s]+/gi, "Cookie: [redacted]");
  return out.trim();
}

function retcodeOf(error: any): number | undefined {
  const raw = error?.retcode ?? error?.retCode ?? error?.ret_code;
  const n = Number(raw);
  return Number.isFinite(n) && n !== 0 ? n : undefined;
}

function knownMessage(message: string, retcode?: number): string | null {
  const m = message.toLowerCase();
  if (m.includes("bank not verified") || m.includes("bank_info")) {
    return "SPX chưa xác minh tài khoản ngân hàng của shop nên chưa tạo được đơn COD. Xác minh tài khoản ngân hàng trên SPX rồi đẩy lại.";
  }
  if (retcode === 20712 || m.includes("duplicated item name")) {
    return "SPX từ chối vì tên món trong payload bị trùng. Đây là lỗi app đóng gói sản phẩm, không phải lỗi địa chỉ khách; kiểm tra biến thể/SKU rồi báo sửa app nếu vẫn lặp lại.";
  }
  if (retcode === 120023 || m.includes("notsupportcoddelliver") || m.includes("notsupportcoddelliveraddress")) {
    return "SPX không hỗ trợ thu COD với trường địa chỉ cũ của tuyến này. App đã thử trường tuyến mới mà vẫn bị từ chối; kiểm tra địa chỉ mới 2 cấp của khách rồi đẩy lại.";
  }
  if (retcode === 2501 || m.includes("location not found")) {
    return "SPX không tìm thấy mã tuyến cho tỉnh/xã đã nhập. Kiểm tra lại tỉnh và xã/phường theo địa giới mới, hoặc giữ địa chỉ cũ đầy đủ để app đối chiếu tuyến.";
  }
  if (retcode === 20402 || m.includes("voucher info invalid")) {
    return "Mã giảm phí SPX không còn áp dụng được cho đơn này. App sẽ tạo không mã khi SPX xác nhận lỗi mã; nếu vẫn lỗi, thử lại sau.";
  }
  if (retcode === 2635 || m.includes("customer reference no")) {
    return "SPX từ chối vì mã tham chiếu khách hàng đã được dùng ở lần gửi trước (mã lỗi 2635). App sinh mã tham chiếu mới cho mỗi lần đẩy; đẩy lại là được, không cần sửa địa chỉ hay dữ kiện đơn.";
  }
  if (m.includes("parse param failed") || retcode === 2002) {
    return "SPX từ chối dữ liệu đơn gửi lên (thiếu mã địa chỉ/mã tuyến hoặc khối phí). Đây là lỗi app/SPX, không sửa địa chỉ khách vội; thử lại và báo lỗi kèm mã đơn nếu vẫn lặp lại.";
  }
  if (m.includes("data not found")) {
    return "SPX không tìm thấy vận đơn này trong tài khoản shop đang kết nối. Kiểm tra mã vận đơn và tài khoản SPX.";
  }
  if (m.includes("unauthorized") || retcode === 10010) {
    return "Phiên đăng nhập SPX đã hết hạn. Đăng nhập lại portal SPX và cập nhật cookie trong cấu hình app, không gửi cookie qua chat.";
  }
  return null;
}

export function classifySpxPushError(error: unknown): ClassifiedSpxPushError {
  const e: any = error || {};
  const rawMessage = scrubSpxPushMessage(String(e?.message || error || ""));
  const retcode = retcodeOf(e);
  const code = String(e?.code || "");
  const uncertain = Boolean(e?.uncertain) || code === "SPX_OUTCOME_UNKNOWN";
  const known = knownMessage(rawMessage, retcode);
  const step = typeof e?.spxStep === "string" ? e.spxStep : undefined;
  const withStep = (msg: string) =>
    step && SPX_STEP_LABELS[step] && !msg.includes(SPX_STEP_LABELS[step])
      ? `Lỗi ở bước ${SPX_STEP_LABELS[step]}: ${msg}`
      : msg;

  if (uncertain) {
    return {
      category: "UNCERTAIN",
      code: code || "SPX_OUTCOME_UNKNOWN",
      retcode,
      retryable: false,
      userAction:
        "Chưa rõ SPX đã tạo vận đơn hay chưa. Kiểm tra danh sách đơn trên SPX và đối chiếu trong app trước khi đẩy lại để tránh trùng vận đơn/COD.",
      status: 502,
      message: withStep(known ||
        rawMessage ||
        "Chưa rõ SPX đã xử lý yêu cầu hay chưa. Kiểm tra lại trên SPX trước khi thử lại."),
      uncertain: true,
      step,
    };
  }

  if (
    code === "SPX_COOKIE_EXPIRED" ||
    retcode === 10010 ||
    /phiên.*spx.*hết hạn|unauthorized/i.test(rawMessage)
  ) {
    return {
      category: "CONFIG",
      code: code || "SPX_COOKIE_EXPIRED",
      retcode,
      retryable: false,
      userAction:
        "Đăng nhập lại portal SPX và cập nhật cookie trong cấu hình app, không gửi cookie qua chat, rồi đẩy lại.",
      status: 401,
      message: withStep(known || rawMessage || "Phiên đăng nhập SPX đã hết hạn."),
      uncertain: false,
      step,
    };
  }

  if (
    code === "SPX_COOKIE_NOT_CONFIGURED" ||
    code === "SPX_NOT_CONFIGURED" ||
    /chưa cấu hình spx|chưa có app-id|app-secret|mã user spx|địa chỉ kho\/lấy hàng|người gửi spx|bank not verified/i.test(
      rawMessage
    )
  ) {
    return {
      category: "CONFIG",
      code: code || "SPX_CONFIG_INCOMPLETE",
      retcode,
      retryable: false,
      userAction:
        "Kiểm tra cấu hình SPX/người gửi và tài khoản ngân hàng COD trên SPX, sửa xong rồi đẩy lại.",
      status: 400,
      message: withStep(known || rawMessage),
      uncertain: false,
      step,
    };
  }

  if (
    code === "AMBIGUOUS_LEGACY_ADDRESS" ||
    /địa chỉ.*(chưa đủ|không khớp|bị chia|sai tuyến|lệch tuyến|không xác định được tuyến|kiểm tra lại xã|kiểm tra lại quận|kiểm tra lại tỉnh|số điện thoại|sản phẩm|cân nặng|thu hộ cod|số lượng|biến thể|tồn kho|trạng thái)/i.test(
      rawMessage
    ) ||
    /thiếu (số điện thoại|địa chỉ|sản phẩm)/i.test(rawMessage)
  ) {
    return {
      category: "DATA",
      code: code || "ORDER_DATA_INVALID",
      retcode,
      retryable: false,
      userAction:
        "Sửa đúng dữ kiện trên đơn được nêu trong lỗi rồi đẩy lại; không tạo vận đơn thay thế khi chưa chắc tuyến.",
      status: 400,
      message: withStep(known || rawMessage),
      uncertain: false,
      step,
    };
  }

  if (retcode === 20712 || /duplicated item name/i.test(rawMessage)) {
    return {
      category: "APP",
      code: "SPX_DUPLICATE_ITEM_NAME",
      retcode,
      retryable: false,
      userAction:
        "Kiểm tra dòng sản phẩm/biến thể của đơn; nếu đúng mà vẫn lỗi thì đây là lỗi app cần sửa, không sửa địa chỉ khách.",
      status: 400,
      message: withStep(known || rawMessage),
      uncertain: false,
      step,
    };
  }

  if (retcode !== undefined) {
    return {
      category: "SPX",
      code: code || `SPX_${retcode}`,
      retcode,
      retryable: retcode >= 5000 || retcode === 2002,
      userAction:
        "SPX đã từ chối chắc chắn nên chưa có vận đơn mới. Sửa nguyên nhân SPX nêu rồi đẩy lại; nếu nguyên nhân không rõ, gửi mã đơn và mã lỗi SPX để kiểm tra app.",
      status: 502,
      message: withStep(known ||
        (rawMessage
          ? `SPX từ chối yêu cầu (mã lỗi ${retcode}): ${rawMessage}`
          : `SPX từ chối yêu cầu (mã lỗi ${retcode}). Chưa tạo vận đơn mới.`)),
      uncertain: false,
      step,
    };
  }

  const technical =
    /prisma|invalid .*invocation|database|connection|econn|timeout|stack|fetch failed|network/i.test(
      rawMessage
    );
  return {
    category: "APP",
    code: code || "SPX_PUSH_APP_ERROR",
    retryable: true,
    userAction:
      "Thử lại sau ít phút. Nếu vẫn lỗi, gửi mã đơn và thời gian đẩy để kiểm tra log app/SPX; không sửa địa chỉ khách nếu địa chỉ đã đúng.",
    status: 500,
    message: withStep(
      technical
        ? "App chưa xử lý được yêu cầu SPX do lỗi kết nối/hệ thống. Chưa khẳng định đã tạo vận đơn; kiểm tra lại đơn trước khi đẩy lại."
        : known || rawMessage || "App chưa xử lý được yêu cầu SPX. Vui lòng thử lại."
    ),
    uncertain: false,
    step,
  };
}

export function spxPushErrorBody(error: unknown) {
  const c = classifySpxPushError(error);
  return {
    success: false,
    error: c.message,
    category: c.category,
    code: c.code,
    ...(c.retcode !== undefined ? { retcode: c.retcode, retCode: c.retcode } : {}),
    retryable: c.retryable,
    userAction: c.userAction,
    uncertain: c.uncertain,
    ...(c.step ? { step: c.step } : {}),
  };
}
