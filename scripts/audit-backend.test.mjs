// Focused unit tests for worker A audit fixes. Run: node --test scripts/audit-backend.test.mjs
// Imports the pure TS libs directly (Node type-stripping); no DB/network.
import test from "node:test";
import assert from "node:assert/strict";
import {
  TtlCache,
  applyOwnReaction,
  isAllowedReactionEmoji,
  isValidEntityId,
  timingSafeEqualText,
  validateFacebookProfileUrl,
  validatePublicDomain,
} from "../src/lib/securityUtils.ts";
import { parseRange, safeDisplayName, validateUpload } from "../src/lib/uploadValidation.ts";
import { sanitizeLabelHtml } from "../src/lib/labelSanitize.ts";
import {
  invalidateThreadControl,
  isConversationRoutingUnavailableError,
  isThreadControlCached,
  isThreadControlError,
  isThreadControlledByAnotherAppError,
  markThreadControlOwned,
  sendWithThreadControlFallback,
} from "../src/lib/threadControlCache.ts";
import { RequestTiming } from "../src/lib/timing.ts";

test("timingSafeEqualText", () => {
  assert.equal(timingSafeEqualText("abc", "abc"), true);
  assert.equal(timingSafeEqualText("abc", "abd"), false);
  assert.equal(timingSafeEqualText("abc", "abcd"), false);
});

test("TtlCache expires and invalidates (session revocation cache)", () => {
  let now = 1000;
  const cache = new TtlCache(5000, 2, () => now);
  cache.set("h1", false);
  assert.equal(cache.get("h1"), false);
  now += 5001;
  assert.equal(cache.get("h1"), undefined);
  cache.set("h2", false);
  cache.delete("h2");
  assert.equal(cache.get("h2"), undefined);
});

test("entity id + emoji validation", () => {
  assert.equal(isValidEntityId("fb_conv_123_456"), true);
  assert.equal(isValidEntityId("../etc"), false);
  assert.equal(isValidEntityId(""), false);
  assert.equal(isAllowedReactionEmoji("👍"), true);
  assert.equal(isAllowedReactionEmoji("<script>"), false);
});

test("applyOwnReaction set/clear preserves others, idempotent", () => {
  let r = applyOwnReaction([{ emoji: "❤️", count: 1, users: ["Khách"] }], "👍");
  assert.deepEqual(r, [
    { emoji: "❤️", users: ["Khách"], count: 1 },
    { emoji: "👍", users: ["Bạn"], count: 1 },
  ]);
  r = applyOwnReaction(r, "👍");
  assert.equal(r.find((x) => x.emoji === "👍").count, 1);
  r = applyOwnReaction(r, null);
  assert.deepEqual(r, [{ emoji: "❤️", users: ["Khách"], count: 1 }]);
});

test("fbProfileUrl validation", () => {
  assert.ok(validateFacebookProfileUrl("https://www.facebook.com/some.user"));
  assert.ok(validateFacebookProfileUrl("https://facebook.com/profile.php?id=123"));
  assert.equal(validateFacebookProfileUrl("javascript:alert(1)"), null);
  assert.equal(validateFacebookProfileUrl("https://facebook.com.evil.example/x"), null);
  assert.equal(validateFacebookProfileUrl("http://facebook.com/x"), null);
  assert.equal(validateFacebookProfileUrl("https://user:pass@facebook.com/x"), null);
});

test("publicDomain must be HTTPS except localhost", () => {
  assert.ok(validatePublicDomain("https://omnicrm.example.com"));
  assert.ok(validatePublicDomain("http://localhost:3000"));
  assert.ok(validatePublicDomain("http://127.0.0.1:3000"));
  assert.equal(validatePublicDomain("http://omnicrm.example.com"), null);
});

test("upload magic bytes", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  assert.equal(validateUpload("a.jpg", jpeg).ok, true);
  assert.equal(validateUpload("a.png", jpeg).ok, false);
  assert.equal(validateUpload("../../a.jpg", jpeg).ok, true);
  assert.equal(safeDisplayName("../../etc/passwd.jpg"), "passwd.jpg");
  const pdf = Buffer.from("%PDF-1.7\n");
  assert.equal(validateUpload("a.pdf", pdf).contentType, "application/pdf");
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom")]);
  assert.equal(validateUpload("a.mp4", mp4).ok, true);
  assert.equal(validateUpload("a.mov", mp4).ok, false);
  const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0]);
  assert.equal(validateUpload("a.webm", webm).ok, true);
  const mp3 = Buffer.from("ID3\x03\x00");
  assert.equal(validateUpload("a.mp3", mp3).ok, true);
  const wav = Buffer.from("RIFF\x24\x00\x00\x00WAVE");
  assert.equal(validateUpload("a.wav", wav).ok, true);
  assert.equal(validateUpload("a.txt", Buffer.from("xin chào")).ok, true);
  assert.equal(validateUpload("a.txt", Buffer.from([0x00, 0x01])).ok, false);
  assert.equal(validateUpload("a.html", Buffer.from("<html>")).ok, false);
  assert.equal(validateUpload("a.svg", Buffer.from("<svg>")).ok, false);
  const docx = Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    Buffer.from("[Content_Types].xml word/document.xml"),
  ]);
  assert.equal(validateUpload("a.docx", docx).ok, true);
  assert.equal(validateUpload("a.xlsx", docx).ok, false);
});

test("range parsing", () => {
  assert.deepEqual(parseRange("bytes=0-9", 100), { start: 0, end: 9 });
  assert.deepEqual(parseRange("bytes=90-", 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange("bytes=-10", 100), { start: 90, end: 99 });
  assert.equal(parseRange("bytes=100-", 100), "unsatisfiable");
  assert.equal(parseRange(null, 100), null);
  assert.equal(parseRange("bytes=0-1,3-4", 100), null);
});

test("label sanitize keeps layout, strips script/handlers/urls", () => {
  const dirty =
    '<style>@import "evil.css"; .a{color:red;background:url(http://x)}</style>' +
    '<div style="width:75mm" onclick="alert(1)"><script>alert(1)</script>' +
    '<a href="javascript:alert(1)">x</a><img src="data:image/svg+xml;base64,AAAA">' +
    "<strong>{TRACKING_BARCODE}</strong></div>";
  const clean = sanitizeLabelHtml(dirty);
  assert.ok(!clean.includes("<script"));
  assert.ok(!clean.includes("onclick"));
  assert.ok(!clean.includes("javascript:"));
  assert.ok(!clean.includes("@import"));
  assert.ok(!clean.includes("url("));
  assert.ok(clean.includes("width:75mm"));
  assert.ok(clean.includes("{TRACKING_BARCODE}"));
});

test("thread control cache + error detection", () => {
  const now = Date.now();
  assert.equal(isThreadControlCached("p1", "u1", now), false);
  markThreadControlOwned("p1", "u1", now);
  assert.equal(isThreadControlCached("p1", "u1", now + 1000), true);
  invalidateThreadControl("p1", "u1");
  assert.equal(isThreadControlCached("p1", "u1", now), false);
  assert.equal(isThreadControlError({ metaSubcode: 2018300 }), true);
  assert.equal(isThreadControlError({ metaCode: 10, metaSubcode: 2018278 }), false);
  assert.equal(
    isConversationRoutingUnavailableError({ metaCode: 27, metaSubcode: 2018464 }),
    true
  );
  assert.equal(
    isThreadControlledByAnotherAppError({ metaCode: 27, metaSubcode: 2018464 }),
    false
  );
});

test("send flow tries direct send before take_thread_control", async () => {
  const calls = [];
  const result = await sendWithThreadControlFallback({
    send: async () => {
      calls.push("send");
      return { message_id: "m1" };
    },
    takeThreadControl: async () => {
      calls.push("take");
    },
    markOwned: () => calls.push("mark"),
    invalidate: () => calls.push("invalidate"),
  });
  assert.equal(result.message_id, "m1");
  assert.deepEqual(calls, ["send", "mark"]);
});

test("send flow: routing unavailable on take does not mask controlled-thread error", async () => {
  let sends = 0;
  await assert.rejects(
    sendWithThreadControlFallback({
      send: async () => {
        sends += 1;
        throw { metaCode: 10, metaSubcode: 2018300 };
      },
      takeThreadControl: async () => {
        throw { metaCode: 27, metaSubcode: 2018464 };
      },
      markOwned: () => {},
      invalidate: () => {},
    }),
    (err) => err.metaSubcode === 2018300
  );
  assert.equal(sends, 1);
});

test("send flow: controlled thread is retried once after successful take", async () => {
  let sends = 0;
  let takes = 0;
  const result = await sendWithThreadControlFallback({
    send: async () => {
      sends += 1;
      if (sends === 1) throw { metaCode: 10, metaSubcode: 2018300 };
      return { message_id: "m2" };
    },
    takeThreadControl: async () => {
      takes += 1;
    },
    markOwned: () => {},
    invalidate: () => {},
  });
  assert.equal(result.message_id, "m2");
  assert.equal(sends, 2);
  assert.equal(takes, 1);
});

test("send flow: outside-24h and Development errors do not take or retry", async () => {
  for (const metaError of [
    { metaCode: 10, metaSubcode: 2018278 },
    { metaCode: 200, metaSubcode: 2018028 },
  ]) {
    let sends = 0;
    let takes = 0;
    await assert.rejects(
      sendWithThreadControlFallback({
        send: async () => {
          sends += 1;
          throw metaError;
        },
        takeThreadControl: async () => {
          takes += 1;
        },
        markOwned: () => {},
        invalidate: () => {},
      }),
      (err) => err === metaError
    );
    assert.equal(sends, 1);
    assert.equal(takes, 0);
  }
});

test("timing header has stages, no payload", () => {
  const t = new RequestTiming();
  t.mark("config");
  t.mark("graph");
  const h = t.header();
  assert.ok(h.includes("config;dur="));
  assert.ok(h.includes("total;dur="));
});

import fs from "node:fs";
test("await fixes + middleware cron diagnostics are wired", () => {
  const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  assert.ok(read("src/app/api/facebook/conversations/read-status/route.ts").includes("await markAllConversationsAsRead"));
  assert.ok(read("src/app/api/facebook/conversations/read-status/route.ts").includes("await setConversationReadStatus"));
  assert.ok(read("src/app/api/facebook/test-token/route.ts").includes("await addOrUpdateConnectedPage"));
  const mw = read("src/middleware.ts");
  assert.ok(mw.includes('"/api/cron/find-customer"'));
  assert.ok(mw.includes('"/api/cron/spx-tracking-health"'));
  assert.ok(!read("src/app/api/upload/route.ts").includes("writeFileSync"));
  assert.ok(!read("src/app/api/facebook/test-cookie/route.ts").includes("writeFileSync"));
});
