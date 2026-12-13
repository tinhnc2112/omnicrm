export interface RepeatOrderMessage {
  id: string;
  content: string;
  createdAt: Date | number | string;
  senderType?: string;
}

export interface RepeatOrderIntent {
  messageId: string;
  messageCreatedAt: Date;
  confirmationMessageId: string;
  score: number;
  threshold: number;
  reasons: string[];
}

export interface RepeatOrderOptions {
  isReturningCustomer?: boolean;
}

function normalizeText(value: string): string {
  // Giu phan biet dung/dung/dung TRUOC khi bo dau: "dung" (xac nhan),
  // "dung" (cam/tu choi) va "dung" (su dung) deu thanh "dung" neu bo dau
  // truoc, khien cau tu choi tron thanh xac nhan ngan. \b cua JS la ASCII
  // nen khong dung duoc quanh chu "d" co dau — dung lookaround Unicode.
  const preserved = (value || "").normalize("NFC")
    .replace(/(?<![\p{L}\p{N}])\u0111\u1eebng(?![\p{L}\p{N}])/giu, " camdung ")
    .replace(/(?<![\p{L}\p{N}])\u0111\u00fang(?![\p{L}\p{N}])/giu, " dungxacnhan ")
    .replace(/(?<![\p{L}\p{N}])\u0111\u00f9ng(?![\p{L}\p{N}])/giu, " sudung ");
  return ` ${preserved
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;
}

const PRODUCT_RE =
  /\b(bot\s*)?(toi|hanh|gung|nghe|ot|rieng|sa|tieu)\b|\b(combo|gia vi|hu bot|goi bot)\b/;
const QUANTITY_RE =
  /\b(\d+|mot|hai|ba|bon|nam|sau|bay|tam|chin|muoi)\s*(hu|goi|tui|hop|kg|ky|gram|g)\b|\b(100|200)\s*(g|gram)\b|\b\d+\s*(hu|goi|tui|hop)\b/;
const STRONG_VERB_RE =
  /\b(dat|lay|mua|chot|gui|ship|giao|order)\b|\b(lam|dong|goi|chuan bi)\s+cho\b|\b(len don|tao don|chot don|dat don)\b/;
const REQUEST_RE =
  /\b(cho|gui|ship|giao|lay|dat)\s+(em|chi|anh|co|bac|minh|toi|e|c)\b|\b(em|chi|anh|co|bac|minh|toi|e|c)\s+(lay|dat|mua|chot)\b/;
// "dinh" mot minh thuong la "dinh cuc/dinh lai" (von cuc) chu khong phai
// "dinh mua"; "can" mot minh co the la can tu van/can trong luong. Chi tinh
// mong muon khi di kem dong tu mua/lay/dat hoac san pham/so luong ro rang.
const DESIRE_RE =
  /\b(muon|dinh|tinh)\s+(mua|lay|dat|chot|gui|thu|them)\b|\bcan\s+(them|bot|hu|goi|combo|\d)/;
// Khong tinh "lai/tiep/nua" dung mot minh: "dinh lai", "mo lai", "goi lai",
// "co nua thoi" (con nua hop) deu la ngu canh don cu, khong phai dat lai.
// Chi tinh cum dat lai ro nghia hoac so luong kem "nua" ("1 hu nua").
const REPEAT_RE =
  /\b(them|dot nay|lan nay|nhu moi khi|van vay|van the|cho cu|nha cu|so do|dia chi do|gui ve day|ve day|nhu truoc|nhu hom truoc|giong lan truoc|nhu lan truoc|mua tiep|lay tiep|dat tiep|gui tiep|giao tiep|tiep cho|mua lai|lay lai|dat lai|gui lai|mua nua|lay nua|gui nua|them nua)\b|\b(hu|goi|tui|hop|kg|ky)\s+nua\b/;
// Cum dat them ro rang cho truong hop khong nhac ten san pham
// ("them 1 hu nua", "van 2 hu nhu truoc"). So luong + "nua" mo ho
// ("hai tui" tu "hai tui bay", "co nua thoi") khong du de len don.
const EXPLICIT_REPEAT_QTY_RE =
  /\b(them|mua tiep|lay tiep|dat tiep|nhu truoc|nhu cu|van vay|giong lan truoc)\b/;
// Ngu canh don cu: da nhan hang, cam on, khieu nai, hoi tinh trang don.
// Chi len don moi neu sau do khach the hien y dat mua moi ro rang.
const POST_ORDER_RE =
  /\b(da nhan|nhan duoc|nhan hang|nhan roi|hang roi|giao roi|da giao|giao thanh cong|cam on|lua dao|von cuc|dinh cuc|dinh lai|khong xai duoc|khong dung duoc|khong thay goi|shipper|chua thay giao|chua nhan duoc|kiem tra don|tinh trang don|don cua (em|chi|anh|co|bac|minh)|hoan ve|hoan hang|tra hang|khieu nai|phan nan|that vong|giao thieu|thieu hang|hu hong|nua hop|nua thoi|moi hop|sap het|dung het)\b/;
const OLD_INFO_RE =
  /\b(dia chi|sdt|so dien thoai|so|thong tin|cho|nha)\s+(cu|do)\b|\b(van dia chi|nhu cu|dia chi nhu truoc|gui ve dia chi cu|so cu|thong tin cu)\b/;
const EXPLICIT_COMMIT_RE =
  /\b(chot|len don|tao don|dat don|chot don|gui di|cu gui|ship di|giao di|di em|di chi|nhe em|nha em)\b/;
const SHORT_CONFIRM_RE =
  /^\s*(u|uh|um|dung roi|dungxacnhan( roi)?|ok|oke|okay|vang|da|duoc|dc|dong y|gui di|cu gui|chot|the nhe|vay nhe|nhu vay|van vay|duoc day|ok gui|uh gui|nhu lan truoc|giong vay|giong lan truoc|van nhu cu|nhu cu)\s*$/;
const AGENT_PROMPT_RE =
  /\b(dia chi cu|so cu|thong tin cu|gui ve|chot don|len don|xac nhan|dung khong|dungxacnhan khong|duoc khong|gui nhe|gui a|lay khong|dat khong)\b/;
const HARD_NEGATIVE_RE =
  /\b(camdung|huy|khong lay|khong mua|thoi khong|dung gui|hoan lai|de sau|chua lay|chua mua|de suy nghi|de xem|tam thoi chua|khoan|tu tu|chua chot)\b/;
const CONDITIONAL_RE =
  /\b(neu|gia su|truong hop|con thi|duoc thi|re thi|tot thi)\b/;
const INQUIRY_RE =
  /\b(gia(?! vi)|bao nhieu|xin gia|menu|tu van|cong dung|cach (dung|sudung)|(dung|sudung) sao|(dung|sudung) nhu the nao|tot khong|co tac dung|con hang|con khong|het chua|con bot|ship bao nhieu|phi ship|mien ship)\b/;

function hasCommitment(text: string): boolean {
  return STRONG_VERB_RE.test(text) || REQUEST_RE.test(text) || EXPLICIT_COMMIT_RE.test(text);
}

function isBlocked(text: string): boolean {
  if (HARD_NEGATIVE_RE.test(text) || CONDITIONAL_RE.test(text)) return true;
  // A question remains a question unless the same message also contains a
  // clear commitment plus product/quantity (e.g. "gia sao, ok lay 2 hu").
  if (INQUIRY_RE.test(text)) {
    const clearCommitment =
      EXPLICIT_COMMIT_RE.test(text) ||
      (hasCommitment(text) && PRODUCT_RE.test(text) && QUANTITY_RE.test(text));
    if (!clearCommitment) return true;
  }
  return false;
}

function scoreText(text: string, reasons: string[]): number {
  let score = 0;
  if (PRODUCT_RE.test(text)) { score += 25; reasons.push("product"); }
  if (QUANTITY_RE.test(text)) { score += 15; reasons.push("quantity"); }
  if (EXPLICIT_COMMIT_RE.test(text)) { score += 45; reasons.push("explicit-commit"); }
  else if (STRONG_VERB_RE.test(text) || REQUEST_RE.test(text)) { score += 35; reasons.push("order-verb"); }
  else if (DESIRE_RE.test(text)) { score += 20; reasons.push("desire"); }
  if (REPEAT_RE.test(text)) { score += 20; reasons.push("repeat-marker"); }
  if (OLD_INFO_RE.test(text)) { score += 20; reasons.push("old-info"); }
  if (PRODUCT_RE.test(text) && REPEAT_RE.test(text) && !hasCommitment(text)) {
    score += 20; reasons.push("implicit-repeat-order");
  }
  return score;
}

export function isExplicitProductOrder(value: string): boolean {
  const text = normalizeText(value);
  return !isBlocked(text) && PRODUCT_RE.test(text) && hasCommitment(text);
}

export function isOldInfoConfirmation(value: string): boolean {
  return OLD_INFO_RE.test(normalizeText(value));
}

/**
 * Contextual repeat/new order detector.
 *
 * Returning customers (a closed order exists) need score >= 60: product +
 * an order verb/request is enough, even without "them/dia chi cu".
 * New customers need >= 85, so product + verb alone does not create an
 * order; they need quantity/repeat/old-info or an explicit commitment.
 * Nearby customer messages (2h) are combined, and a short customer "ok /
 * dung roi / gui di" counts when the Page just asked to confirm old
 * details or sending, with product context nearby.
 */
export function detectRepeatOrderIntent(
  messages: RepeatOrderMessage[],
  options: RepeatOrderOptions = {}
): RepeatOrderIntent | null {
  const threshold = options.isReturningCustomer ? 60 : 85;
  const sorted = [...messages]
    .filter((m) => m.content)
    .map((m) => ({ ...m, ms: new Date(m.createdAt).getTime(), text: normalizeText(m.content) }))
    .filter((m) => !Number.isNaN(m.ms))
    .sort((a, b) => a.ms - b.ms);

  let latest: RepeatOrderIntent | null = null;
  let latestConfirmationMs = 0;

  for (let i = 0; i < sorted.length; i++) {
    const message = sorted[i];
    const isCustomer = !message.senderType || message.senderType === "CUSTOMER";
    if (!isCustomer) continue;
    // Cau tu choi sau do huy intent truoc trong cung cua so 2h (vd
    // "cho em bot toi" roi "dung gui nua"): khong giu intent cu.
    if (
      HARD_NEGATIVE_RE.test(message.text) &&
      !EXPLICIT_COMMIT_RE.test(message.text) &&
      latest &&
      message.ms - latestConfirmationMs <= 2 * 60 * 60 * 1000
    ) {
      latest = null;
      latestConfirmationMs = 0;
    }

    // Combine this customer message with nearby customer messages before it
    // (product in one bubble, quantity/confirmation in the next).
    const nearbyCustomer = sorted.filter(
      (m) =>
        (!m.senderType || m.senderType === "CUSTOMER") &&
        m.ms <= message.ms &&
        message.ms - m.ms <= 2 * 60 * 60 * 1000
    );
    const combined = nearbyCustomer.map((m) => m.text).join(" ");
    const reasons: string[] = [];
    let score = scoreText(combined, reasons);
    if (options.isReturningCustomer) { score += 10; reasons.push("returning-customer"); }
    if (
      options.isReturningCustomer &&
      QUANTITY_RE.test(combined) &&
      EXPLICIT_REPEAT_QTY_RE.test(combined) &&
      !PRODUCT_RE.test(combined)
    ) {
      score += 20; reasons.push("repeat-quantity-context");
    }

    // Khach dang noi ve don cu (da nhan/cam on/khieu nai/hoi giao hang):
    // chi tinh la dat moi neu tu tin do tro di co y dat mua ro rang
    // (dong tu dat/lay/gui kem san pham, so luong hoac "them").
    const firstPostOrder = nearbyCustomer.find((m) => POST_ORDER_RE.test(m.text));
    // Dong tu "dat/lay/mua" dung mot minh trong ngu canh don cu thuong la
    // ke lai don da dat ("anh dat 5 don deu nhan duoc het"), khong phai
    // dat moi. Chi tinh khi co cum yeu cau/chot/dat them ro rang.
    const clearNewOrderAfterPostOrder =
      !firstPostOrder ||
      nearbyCustomer.some(
        (m) =>
          m.ms >= firstPostOrder.ms &&
          (EXPLICIT_COMMIT_RE.test(m.text) ||
            /\b(them|mua tiep|lay tiep|dat tiep)\b/.test(m.text) ||
            (/\bcho\s+(em|chi|anh|co|bac|minh|toi|e|c)\b/.test(m.text) &&
              !/\b(giao|ship|gui) cho\b/.test(m.text))) &&
          (PRODUCT_RE.test(m.text) || QUANTITY_RE.test(m.text)) &&
          !isBlocked(m.text)
      );

    const shortConfirm = SHORT_CONFIRM_RE.test(message.text.trim());
    if (shortConfirm) {
      const agentPrompt = [...sorted].reverse().find(
        (m) =>
          m.senderType === "AGENT" &&
          m.ms < message.ms &&
          message.ms - m.ms <= 2 * 60 * 60 * 1000 &&
          AGENT_PROMPT_RE.test(m.text)
      );
      // Ngu canh san pham phai den tu khach, hoac tu chinh tin Trang hoi
      // xac nhan don. Tin Trang gioi thieu san pham/gia khong du, vi AI
      // Trang thuong liet ke san pham trong moi hoi thoai.
      const productContext =
        PRODUCT_RE.test(combined) ||
        (agentPrompt ? PRODUCT_RE.test(agentPrompt.text) : false);
      if (agentPrompt && productContext && clearNewOrderAfterPostOrder) {
        score = Math.max(score, threshold);
        reasons.push("short-confirm-after-page-prompt");
      } else {
        continue;
      }
    }

    if (isBlocked(message.text)) continue;
    if (!clearNewOrderAfterPostOrder) continue;
    // A hard negative anywhere in the nearby customer segment cancels an
    // earlier tentative order unless this latest message re-commits.
    const segmentBlocked = nearbyCustomer.some((m) => HARD_NEGATIVE_RE.test(m.text) || CONDITIONAL_RE.test(m.text));
    if (segmentBlocked && !EXPLICIT_COMMIT_RE.test(message.text)) continue;
    if (score < threshold) continue;
    const repeatQuantityOnly =
      options.isReturningCustomer &&
      QUANTITY_RE.test(combined) &&
      EXPLICIT_REPEAT_QTY_RE.test(combined);
    if (!PRODUCT_RE.test(combined) && !shortConfirm && !repeatQuantityOnly) continue;
    if (!hasCommitment(combined) && !shortConfirm && !reasons.includes("implicit-repeat-order") && !reasons.includes("repeat-quantity-context")) continue;

    const anchor =
      nearbyCustomer.find((m) => PRODUCT_RE.test(m.text) && hasCommitment(m.text)) || message;
    latestConfirmationMs = message.ms;
    latest = {
      messageId: anchor.id,
      messageCreatedAt: new Date(anchor.ms),
      confirmationMessageId: message.id,
      score,
      threshold,
      reasons: [...new Set(reasons)],
    };
  }
  return latest;
}
