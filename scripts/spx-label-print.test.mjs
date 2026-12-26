// In nhãn SPX 75x80 (sự cố đơn 0159, 26/12/2026): nhãn in ra 2 tem +
// lỗi font vì cài đặt in Edge để khổ A4/70x80 + tỉ lệ 85%, driver thu
// trang xuống bề ngang 75mm. Code phải khóa cứng khổ 75x80, lề 0, khung
// nhãn đúng 1 trang và font Arial đủ lớn cho máy nhiệt 203dpi.
// Run: node --test scripts/spx-label-print.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("mẫu nhãn: Arial 10px, khóa khung 75x80, không Verdana 9px", () => {
  const tpl = read("src/lib/spxLabelTemplate.ts");
  assert.match(tpl, /font-family: Arial,Helvetica,sans-serif; font-size: 10px;/);
  assert.match(tpl, /width: 75mm; max-height: 80mm;/);
  assert.doesNotMatch(tpl, /font-family: verdana/i);
  assert.doesNotMatch(tpl, /font-size: 9px/);
});

test("HTML nhãn: @page 75x80 lề 0, body khóa 75x80, charset utf-8", () => {
  const svc = read("src/lib/spxLabelService.ts");
  assert.match(svc, /<meta charset="utf-8">/);
  assert.match(svc, /@page\{size:75mm 80mm;margin:0\}/);
  assert.match(svc, /width:75mm;height:80mm;overflow:hidden/);
  assert.doesNotMatch(svc, /font-family:verdana/i);
});

test("modal in: mỗi nhãn 1 trang 75x80, nhắc chọn đúng khổ/lề/tỉ lệ", () => {
  const modal = read("src/components/modals/SpxLabelPrintModal.tsx");
  assert.match(modal, /@page\{size:75mm 80mm;margin:0\}/);
  assert.match(modal, /\.spx-label-page\{width:75mm;height:80mm;overflow:hidden/);
  assert.match(modal, /khổ 75×80, lề Không\/None, tỉ lệ 100%/);
});
