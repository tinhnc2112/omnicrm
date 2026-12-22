import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  isPlaceholderCustomerName,
  realCustomerName,
  profileDisplayName,
  customerNameFromRawConversation,
} from "../src/lib/customerNameLogic.js";

test("moi dang placeholder deu nhan dien duoc", () => {
  for (const name of ["Khách Hàng Facebook", "Khách hàng Facebook", "Khách Facebook (1234)", "Người dùng Facebook", "", null]) {
    assert.equal(isPlaceholderCustomerName(name), true, String(name));
  }
  assert.equal(isPlaceholderCustomerName("Ngọc An"), false);
});

test("ten that thang placeholder, khong ghi de ten that", () => {
  assert.equal(realCustomerName("Khách Hàng Facebook", "Ngọc An"), "Ngọc An");
  assert.equal(realCustomerName("Khách Facebook (1234)"), null);
});

test("profile ghep first/last, loi profile khong thanh ten", () => {
  assert.equal(profileDisplayName({ first_name: "Ngọc", last_name: "An" }), "Ngọc An");
  assert.equal(profileDisplayName({ name: "Khách Hàng Facebook" }), null);
  assert.equal(profileDisplayName(null), null);
});

test("ten lay tu participants hoac from cua tin khach", () => {
  assert.equal(customerNameFromRawConversation({ participants: { data: [{ id: "page", name: "Trang" }, { id: "1", name: "Thu Thuy" }] } }, "page"), "Thu Thuy");
  assert.equal(customerNameFromRawConversation({ participants: { data: [{ id: "1" }] }, messages: { data: [{ from: { id: "1", name: "Thu Thuy" } }] } }, "page"), "Thu Thuy");
});

test("webhook/sync sua placeholder va backfill khi dong bo", () => {
  const store = fs.readFileSync(new URL("../src/lib/realConversationsStore.ts", import.meta.url), "utf8");
  const client = fs.readFileSync(new URL("../src/lib/metaFacebookClient.ts", import.meta.url), "utf8");
  assert.match(store, /repairPlaceholderCustomerNames/);
  assert.match(store, /isPlaceholderCustomerName\(customer\.name\)/);
  assert.doesNotMatch(client, /name: "Khách Hàng Facebook"/);
});

test("luu don ghi ten sua tay vao ho so, placeholder khong ghi de", () => {
  const orders = fs.readFileSync(new URL("../src/app/api/orders/route.ts", import.meta.url), "utf8");
  assert.match(orders, /realCustomerName\(finalCustomerName\)/);
  assert.match(orders, /tx\.customer\.updateMany/);
  assert.match(orders, /realCustomerName\(editedName, o\.customerName\)/);
});

test("webhook/echo lay ten tu participants khi profile PSID bi chan", () => {
  const store = fs.readFileSync(new URL("../src/lib/realConversationsStore.ts", import.meta.url), "utf8");
  // helper + webhook khach + echo tin Trang + backfill Dong bo
  assert.ok((store.match(/resolveCustomerNameViaConversation/g) || []).length >= 4);
  assert.match(store, /getConversationByUserId\(pageId, pageAccessToken, psid, 5\)/);
  // backfill quet thang placeholder, khong lay 500 khach moi nhat roi loc
  assert.match(store, /startsWith: "Khách Facebook"/);
  assert.doesNotMatch(store, /take: 500/);
});
