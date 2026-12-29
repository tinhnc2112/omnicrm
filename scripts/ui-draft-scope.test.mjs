// UI/store scope guards (priority 1+8):
// - chat draft/file/human-agent confirmation and POS draft are keyed by
//   conversation/customer, never carried to the next customer;
// - no first-conversation fallback in chat/POS columns;
// - POS save never overwrites a NEW order matched only by last 9 phone
//   digits of a different customer;
// - comment/unsupported sends report failure instead of fake "sent";
// - attachment partial success is surfaced and retry sends only the
//   failed attachments;
// - unimplemented Settings/carrier config is labelled, never fake-saved;
// - order detail modal keeps edits across new object identity and does
//   not mutate store items when closed without saving.
// Run: node --test scripts/ui-draft-scope.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const store = read("src/stores/useCrmStore.ts");
const chat = read("src/components/conversations/ChatMiddleColumn.tsx");
const pos = read("src/components/conversations/PosOrderRightColumn.tsx");
const settings = read("src/app/settings/page.tsx");
const carrier = read("src/components/modals/CarrierConfigModal.tsx");
const orderModal = read("src/components/modals/OrderPancakeDetailModal.tsx");
const createModal = read("src/components/modals/CreateOrderDedicatedModal.tsx");

test("no first-conversation fallback in chat/POS/store submit", () => {
  for (const src of [chat, pos]) {
    assert.doesNotMatch(src, /conversations\[0\]/);
    assert.match(src, /Khong fallback hoi thoai dau tien/);
  }
  assert.doesNotMatch(store, /state\.conversations\[0\]/);
});

test("chat draft, files and human-agent confirmation are keyed by conversation", () => {
  assert.match(store, /conversationDrafts: Record<string, ConversationDraft>/);
  assert.match(store, /setConversationDraft: \(conversationId, patch\)/);
  assert.match(chat, /conversationDraft: conv \? s\.conversationDrafts\[conv\.id\] : undefined/);
  assert.match(chat, /const humanAgentConfirmed = conversationDraft\?\.humanAgentConfirmed/);
  // Upload is pinned to the conversation chosen at pick time.
  assert.match(chat, /const uploadConversationId = activeConv\.id/);
  assert.match(chat, /setConversationDraft\(uploadConversationId/);
  // Draft only cleared when the store accepted the send.
  assert.match(chat, /if \(!accepted\) return;\s*\n\s*clearConversationDraft/);
});

test("POS draft is keyed by conversation+customer and swapped on switch", () => {
  assert.match(store, /export function draftOrderOwnerKey/);
  assert.match(store, /draftOrdersByOwner: Record<string, DraftOrderState>/);
  assert.match(store, /switchDraftOrderOwner\(\s*\n?\s*state,\s*\n?\s*draftOrderOwnerKey\(id, nextConv\?\.customerId\)/);
  assert.match(pos, /activateDraftOrderOwner\(posOwnerConversationId, posOwnerCustomerId\)/);
  assert.match(createModal, /activateDraftOrderOwner\(activeConversation\?\.id \|\| conversationId, customer\?\.id\)/);
  // Submit refuses a draft owned by another conversation/customer.
  assert.match(store, /state\.draftOrderOwnerKey !== ownerKey/);
});

test("POS never overwrites NEW order matched only by last 9 phone digits", () => {
  assert.match(pos, /o\.status === "NEW" && !!customer\.id && o\.customerId === customer\.id/);
  assert.match(createModal, /o\.status === "NEW" && !!customer\?\.id && o\.customerId === customer\.id/);
  assert.doesNotMatch(pos, /normPhone\(o\.customerPhone\) === phone;\s*\n\s*\}\)\s*\n\s*\.sort\(\s*\n\s*\(a, b\) =>\s*\n\s*new Date\(b\.createdAt/);
  // Store blocks phone-only NEW in cache and sends exact-match contract.
  assert.match(store, /phoneOnlyNew && !exactNew/);
  assert.match(store, /reuseMatch: "exact-customer"/);
  assert.match(store, /reuseCustomerId: targetCustomerId/);
});

test("comment replies use real API; unsupported/Zalo-file sends are not fake-sent", () => {
  assert.match(store, /conversationId\.startsWith\("fb_comment_"\)/);
  assert.match(store, /\/api\/facebook\/comments\/reply/);
  assert.doesNotMatch(store, /Trả lời bình luận chưa hỗ trợ trong Hộp thư/);
  assert.match(store, /Chưa hỗ trợ gửi tệp qua Zalo trong OmniCRM nên chưa gửi gì cả/);
  assert.doesNotMatch(store, /Hoi thoai khac \(vd binh luan\): giu hanh vi cu/);
  assert.match(store, /tin này chưa được gửi/);
});

test("attachment partial success is surfaced; retry sends only failed files", () => {
  assert.match(store, /resolvePartialSend\(/);
  assert.match(read("src/lib/messageSendPartialLogic.ts"), /attachmentResultCount < sentAttachments\.length/);
  assert.match(store, /sendStatus: "partial" as const/);
  assert.match(store, /sendFailedAttachments: partialAttachments/);
  assert.match(store, /text: retryAttachmentsOnly \? "" : msg\.content/);
  assert.match(chat, /msg\.sendStatus === "partial"/);
  assert.match(chat, /Gửi lại tệp chưa gửi/);
  // Upload failure/partial is toasted, not swallowed.
  assert.match(chat, /Chỉ tải lên được \$\{data\.files\.length\}\/\$\{selectedCount\} tệp/);
});

test("unimplemented settings/carrier config never reports fake save", () => {
  assert.match(settings, /Chia Hội Thoại Cho Sale — chưa triển khai/);
  assert.match(settings, /Phân Quyền \(RBAC\) — chưa triển khai/);
  assert.match(settings, /Chưa triển khai kết nối/);
  assert.doesNotMatch(settings, /ghn_prod_token|Đã kích hoạt|Lưu tất cả cấu hình/);
  assert.match(settings, /const ok = await handleSaveWebhookConfig\(\);\s*\n\s*if \(!ok\) return;/);
  assert.match(carrier, /Kết nối \{carrierCode\} chưa triển khai/);
  assert.doesNotMatch(carrier, /ghn_prod_client_token|SHOP_GV_1092/);
  assert.match(carrier, /\{carrierCode === "SPX" && \(\s*\n\s*<button\s*\n\s*onClick=\{handleSave\}/);
  // SPX payer is loaded from saved config, not defaulted over it.
  assert.match(carrier, /setPayer\(j\.data\.spx\.payer\)/);
});

test("order modal keeps edits on new object and does not mutate store items", () => {
  assert.match(orderModal, /syncedOrderKeyRef\.current === order\.id\) return;/);
  assert.match(orderModal, /order\.items\.map\(\(it\) => \(\{ \.\.\.it \}\)\)/);
  assert.doesNotMatch(orderModal, /updated\[existingIdx\]\.quantity \+= 1/);
  assert.doesNotMatch(orderModal, /upd\[idx\]\.itemNote = note/);
  // Failed save does not close or update the customer.
  assert.match(orderModal, /const saved = await updateOrderInfo\(order\.id, updates\);\s*\n\s*if \(!saved\) return;/);
});
