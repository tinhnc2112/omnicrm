import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { detectRepeatOrderIntent } from "../src/lib/repeatOrderIntent.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const at = (minute) => new Date(Date.UTC(2026, 11, 9, 6, minute));
const returning = { isReturningCustomer: true };
const one = (content, options = returning) =>
  detectRepeatOrderIntent([{ id: "m1", content, createdAt: at(1) }], options);

test("Hien Ngo: explicit product order plus old address", () => {
  const intent = detectRepeatOrderIntent([
    { id: "m1", content: "Cho em hũ bột tỏi 200g và hũ bột tiêu 200g", createdAt: at(34) },
    { id: "m2", content: "Vẫn địa chỉ cũ", createdAt: at(35) },
  ], returning);
  assert.equal(intent?.messageId, "m1");
  assert.ok(intent.score >= intent.threshold);
  assert.ok(intent.reasons.includes("product"));
});

const positives = [
  "đặt thêm bột hành cho chị",
  "lấy thêm 2 hũ bột tỏi",
  "gửi em bột gừng nữa nhé",
  "chốt bột nghệ 200g",
  "ship cho cô 1 gói bột ớt",
  "giao tiếp bột riềng cho bác",
  "mua nữa bột sả",
  "cho chị bột tiêu",
  "em lấy bột hành nhé",
  "đợt này lấy bột tỏi 100g",
  "lần này gửi bột gừng",
  "như mọi khi bột nghệ cho em",
  "vẫn vậy, bột ớt nhé",
  "gửi về chỗ cũ bột riềng",
  "nhà cũ, lấy bột sả",
  "số đó, đặt bột tiêu",
  "địa chỉ đó gửi bột hành",
  "gửi về đây 2 hũ bột tỏi",
  "dat them bot hanh cho chi",
  "lay 2 hu bot toi 200g",
  "gui em bot gung nua",
  "chot 1 goi bot nghe",
  "cho bac bot ot",
  "co lay bot rieng",
  "minh mua bot sa them",
  "len don bot tieu 200g",
  "order bot hanh 2 hu",
  "tiếp cho em bột tỏi",
  "lấy lại bột gừng",
  "đặt tiếp bột nghệ",
  "gửi thêm combo gia vị",
  "em cần thêm bột ớt 200g",
  "bột hành đi em",
  "làm cho chị 2 hũ bột tỏi",
  "đóng cho em bột gừng nhé",
  "mai gửi bột nghệ cho chị",
  "thêm 1 hũ nữa",
  "vẫn 2 hũ như trước",
  "cho e 2hu toi",
  "chị đặt 1 hành 1 tỏi",
  "ship về nhà chị bột sả",
  "tuần này chị lấy bột tiêu",
];
test(`30+ diverse returning-customer positives (${positives.length})`, () => {
  for (const content of positives) assert.ok(one(content), content);
});

test("multi-message product, quantity and confirmation context", () => {
  assert.ok(detectRepeatOrderIntent([
    { id: "m1", content: "Bột hành 200g", createdAt: at(1) },
    { id: "m2", content: "2 hũ nhé", createdAt: at(2) },
    { id: "m3", content: "Gửi về đây", createdAt: at(3) },
  ], returning));
});

test("short confirmation after Page asks about old details", () => {
  for (const reply of ["ừ", "đúng rồi", "ok", "gửi đi", "vâng", "dc"]) {
    assert.ok(detectRepeatOrderIntent([
      { id: "m1", content: "Cho em bột tỏi 200g", createdAt: at(1) },
      { id: "a1", content: "Em gửi về địa chỉ cũ đúng không ạ?", createdAt: at(2), senderType: "AGENT" },
      { id: "m2", content: reply, createdAt: at(3) },
    ], returning), reply);
  }
});

test("new customer needs a stronger commitment", () => {
  assert.equal(one("Cho em hũ bột tỏi", { isReturningCustomer: false }), null);
  assert.ok(one("Chốt 2 hũ bột tỏi 200g", { isReturningCustomer: false }));
  assert.ok(one("Đặt thêm 2 hũ bột hành", { isReturningCustomer: false }));
});

const negatives = [
  "Bột tỏi giá bao nhiêu ạ?",
  "Xin giá bột hành",
  "Bột gừng công dụng gì?",
  "Bột nghệ dùng sao em?",
  "Còn bột ớt không?",
  "Còn hàng không chị?",
  "Bột riềng hết chưa?",
  "Nếu rẻ thì chị lấy bột sả",
  "Còn thì gửi em bột tiêu",
  "Hủy đơn bột tỏi nhé",
  "Thôi không lấy bột hành nữa",
  "Để sau chị đặt bột gừng",
  "Chưa chốt bột nghệ đâu",
  "Để suy nghĩ thêm về bột ớt",
  "Bột tỏi thơm lắm",
  "Bột hành lần trước hơi vón",
  "Ship bao nhiêu vậy em?",
  "Menu gia vị có gì?",
  "Em muốn hỏi bột sả",
  "Cần tư vấn bột tiêu",
  "ok",
  "đúng rồi",
  "nhà chị hết bột tỏi rồi",
  "bột hành dùng hết nhanh quá",
  "mai chị xem lại rồi báo",
];
test(`20+ negatives (${negatives.length})`, () => {
  for (const content of negatives) assert.equal(one(content), null, content);
});

test("complaint about a delivered order never creates an order (Tan Ngoc Lu 13/12)", () => {
  // "hai tui bay" tung bi doc thanh so luong "hai tui", "co nua thoi"
  // thanh dau hieu dat lai, cong diem khach cu du nguong 65/60.
  assert.equal(detectRepeatOrderIntent([
    { id: "m1", content: "Tương sao cũng là đô lừa đảo thôi mới hộp có nữa thôi", createdAt: at(1) },
    { id: "m2", content: "Ko sợ bị troi hại tụi bây hả", createdAt: at(2) },
    { id: "m3", content: "Xe container giờ đây trên đường mà Ko sở à", createdAt: at(3) },
  ], returning), null);
});

test("clumping complaint plus thanks never creates an order (Thao Bui 10/12)", () => {
  // "dinh cuc" tung bi doc thanh mong muon "dinh", "dinh lai" thanh dat lai.
  assert.equal(detectRepeatOrderIntent([
    { id: "m1", content: "bột hành tỏi mở nắp ra sử dụng sao lại bị dính cục lại vậy e", createdAt: at(1) },
    { id: "m2", content: "Chị mở nắp ra xài chị để nơi thoáng mát nhưng chị để ở ngoài nó bị dính cục lại không xài được", createdAt: at(2) },
    { id: "m3", content: "C cảm ơn e", createdAt: at(3) },
  ], { isReturningCustomer: false }), null);
});

const postOrderNegatives = [
  "Em nhận được hàng rồi, cảm ơn shop",
  "Chị nhận rồi nhé, bột hành thơm lắm",
  "Đơn của chị giao tới đâu rồi em",
  "Shipper không thấy gọi cho anh",
  "Bột tỏi bị vón cục không xài được",
  "Hộp bột hành mới có nửa thôi",
  "Cảm ơn em, hàng giao nhanh",
  "Anh đặt 5 đơn đều nhận được hết chỉ có đơn gia vị là không liên lạc được",
];
test(`post-order talk negatives (${postOrderNegatives.length})`, () => {
  for (const content of postOrderNegatives) assert.equal(one(content), null, content);
});

test("clear reorder after receiving the old order still creates an order", () => {
  assert.ok(detectRepeatOrderIntent([
    { id: "m1", content: "Chị nhận được hàng rồi, cảm ơn em", createdAt: at(1) },
    { id: "m2", content: "Gửi thêm cho chị 2 hũ bột hành nữa nhé", createdAt: at(2) },
  ], returning));
  assert.ok(one("Nhận rồi em, lấy thêm bột tỏi 200g"));
  assert.ok(one("Cảm ơn em, chị đặt thêm 1 hũ bột nghệ"));
});

test("Page message alone never creates an order", () => {
  assert.equal(detectRepeatOrderIntent([
    { id: "a1", content: "Em chốt 2 hũ bột tỏi gửi địa chỉ cũ nhé", createdAt: at(1), senderType: "AGENT" },
  ], returning), null);
});

test("manual reconcile and webhook use contextual guard without auto sync", () => {
  const auto = read("src/lib/autoOrderFromPhone.ts");
  const route = read("src/app/api/facebook/conversations/route.ts");
  const store = read("src/lib/realConversationsStore.ts");
  assert.match(auto, /isReturningCustomer: returningCustomerIds\.has/);
  assert.match(auto, /senderType: \{ in: \["CUSTOMER", "AGENT"\] \}/);
  assert.match(auto, /creationReason: JSON\.stringify/);
  assert.match(auto, /auto_order_intent_/);
  assert.doesNotMatch(auto, /allowMissingPhone: true/);
  assert.match(auto, /status: "DELIVERED"/);
  assert.match(auto, /has-open-order/);
  assert.match(route, /reconcileMissingAutoOrders\(\)/);
  assert.match(store, /maybeCreateRepeatOrderForConversation\(conversationId\)/);
});
