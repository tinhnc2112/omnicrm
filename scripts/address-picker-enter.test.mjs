import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const picker = fs.readFileSync(
  new URL("../src/components/orders/AddressPicker.tsx", import.meta.url),
  "utf8"
);

test("Enter selects the highlighted administrative result", () => {
  assert.match(picker, /export function rankAddressOptions/);
  assert.match(picker, /bare\.startsWith\(q\)/);
  assert.match(picker, /const highlightedOption = pickerQuery\.trim\(\) \? filteredLevelOptions\[0\]/);
  assert.match(picker, /e\.key !== "Enter" \|\| e\.nativeEvent\.isComposing/);
  assert.match(picker, /e\.preventDefault\(\);\s+e\.stopPropagation\(\);\s+if \(highlightedOption\) selectLevelOption\(highlightedOption\)/);
  assert.match(picker, /pickerLevel === "province"\) changeProvince/);
  assert.match(picker, /pickerLevel === "district"\) changeDistrict/);
  assert.match(picker, /else changeWard/);
});

test("paste hint is removed but paste parsing stays on address fields", () => {
  assert.doesNotMatch(picker, /Dán địa chỉ đầy đủ để tự điền|Ẩn ô dán địa chỉ/);
  assert.match(picker, /onPaste=\{\(e\) => \{[\s\S]*?applyParsedText\(text/);
  assert.match(picker, /setNote\(null\)/);
});
