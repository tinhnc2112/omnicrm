import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { detectRepeatOrderIntent } from "../src/lib/repeatOrderIntent.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const at = (minute) => new Date(Date.UTC(2026, 11, 9, 6, minute));

test("returning customer explicit order plus old address is detected", () => {
  const intent = detectRepeatOrderIntent([
    { id: "m1", content: "Cho em hu bột tỏi 200g và hu bột tiêu 200g", createdAt: at(34) },
    { id: "m2", content: "Vẫn địa chỉ cũ", createdAt: at(35) },
  ]);
  assert.equal(intent?.messageId, "m1");
  assert.equal(intent?.confirmationMessageId, "m2");
});

test("repeat wording with product is detected without resent phone", () => {
  assert.ok(detectRepeatOrderIntent([
    { id: "m1", content: "Cho em đặt thêm 1 hũ bột hành 200g", createdAt: at(1) },
  ]));
});

test("price inquiry and vague order are not auto-created", () => {
  assert.equal(detectRepeatOrderIntent([
    { id: "m1", content: "Bột tỏi giá bao nhiêu ạ?", createdAt: at(1) },
  ]), null);
  assert.equal(detectRepeatOrderIntent([
    { id: "m1", content: "Cho em hũ bột tỏi", createdAt: at(1) },
  ]), null);
});

test("manual reconcile and webhook use repeat-order guard without auto sync", () => {
  const auto = read("src/lib/autoOrderFromPhone.ts");
  const route = read("src/app/api/facebook/conversations/route.ts");
  const store = read("src/lib/realConversationsStore.ts");
  assert.match(auto, /detectRepeatOrderIntent\(convRows\)/);
  assert.match(auto, /creationSource: "auto_repeat_order_chat"/);
  assert.match(auto, /allowMissingPhone: true/);
  assert.match(auto, /has-open-order/);
  assert.match(auto, /phone-message-already-handled/);
  assert.match(route, /reconcileMissingAutoOrders\(\)/);
  assert.match(store, /maybeCreateRepeatOrderForConversation\(conversationId\)/);
});
