// Unread conversations need a clear background on desktop and mobile,
// while the selected row remains distinguishable from merely unread.
// Run: node --test scripts/unread-conversation-highlight.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("unread row has a clear blue-tinted background", () => {
  const src = read("src/components/conversations/ConversationListColumn.tsx");
  assert.match(src, /bg-\[#E8F4FD\] hover:bg-\[#DCEFFF\] border-l-\[#0071E3\]/);
  assert.doesNotMatch(src, /md:bg-\[#F5F5F7\]\/25/);
});

test("selected unread row is darker with an inset outline", () => {
  const src = read("src/components/conversations/ConversationListColumn.tsx");
  assert.match(src, /isSelected && isUnread/);
  assert.match(src, /bg-\[#D6EBFF\]/);
  assert.match(src, /shadow-\[inset_0_0_0_1px_#A9D3F7\]/);
  assert.match(src, /bg-\[#ECECF0\]/);
});

test("unread name, snippet, time and count are emphasized", () => {
  const src = read("src/components/conversations/ConversationListColumn.tsx");
  assert.match(src, /font-semibold max-md:font-bold text-\[#1D1D1F\]/);
  assert.match(src, /font-medium text-\[#1D1D1F\]/);
  assert.match(src, /font-semibold text-\[#0071E3\]/);
  assert.match(src, /bg-\[#0071E3\] text-white text-\[11px\] font-semibold/);
});
