// Unread conversations need a strong background on desktop and mobile,
// while the selected row remains distinguishable from merely unread.
// Run: node --test scripts/unread-conversation-highlight.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("unread row has a strong blue background and left border", () => {
  const src = read("src/components/conversations/ConversationListColumn.tsx");
  assert.match(src, /bg-\[#CFE8FF\] hover:bg-\[#BFDEFF\] border-l-\[#0057B8\]/);
  assert.match(src, /shadow-\[inset_0_-1px_0_#A9D3F7\]/);
  assert.doesNotMatch(src, /bg-\[#E8F4FD\]/);
});

test("selected unread row is darker with a stronger inset outline", () => {
  const src = read("src/components/conversations/ConversationListColumn.tsx");
  assert.match(src, /isSelected && isUnread/);
  assert.match(src, /bg-\[#A9D6FF\] border-l-\[#0057B8\]/);
  assert.match(src, /shadow-\[inset_0_0_0_2px_#0071E3\]/);
  assert.match(src, /bg-\[#E3E3E8\] border-l-\[#6E6E73\]/);
});

test("unread name, snippet, time and count are strongly emphasized", () => {
  const src = read("src/components/conversations/ConversationListColumn.tsx");
  assert.match(src, /font-bold text-\[#1D1D1F\]/);
  assert.match(src, /font-semibold text-\[#1D1D1F\]/);
  assert.match(src, /font-bold text-\[#0057B8\]/);
  assert.match(src, /bg-\[#0057B8\] text-white text-xs font-bold/);
  assert.match(src, /bg-\[#D70015\] text-white text-xs font-bold/);
  assert.doesNotMatch(src, /bg-\[#FF3B30\]/);
  assert.doesNotMatch(src, /title="Tin nhắn mới chưa đọc"/);
});
