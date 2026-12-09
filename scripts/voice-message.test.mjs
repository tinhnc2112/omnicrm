import test from "node:test";
import assert from "node:assert/strict";
import {
  attachmentPlaceholder,
  graphAttachmentToMessageAttachment,
  isAllowedFacebookCdnUrl,
  normalizeMessageAttachment,
  webhookAttachmentToMessageAttachment,
} from "../src/lib/messageAttachments.ts";

test("Graph voice attachment audio/opus is stored as AUDIO", () => {
  const att = graphAttachmentToMessageAttachment(
    {
      id: "att-1",
      mime_type: "audio/opus",
      name: "voice.ogg",
      size: 7231,
      file_url: "https://cdn.fbsbx.com/voice.ogg?oh=signed&oe=123",
    },
    "msg-1"
  );
  assert.equal(att.type, "AUDIO");
  assert.equal(att.mimeType, "audio/opus");
  assert.equal(attachmentPlaceholder(att), "[Tin nhắn thoại]");
});

test("legacy FILE .ogg row heals to AUDIO at read time", () => {
  const att = normalizeMessageAttachment({
    id: "att-old",
    type: "FILE",
    name: "voice.ogg",
    size: 22084,
    url: "https://cdn.fbsbx.com/voice.ogg?oh=signed",
  });
  assert.equal(att.type, "AUDIO");
  assert.equal(att.mimeType, "audio/ogg");
});

test("webhook audio attachment keeps type and inferred MIME", () => {
  const att = webhookAttachmentToMessageAttachment(
    { type: "audio", payload: { url: "https://cdn.fbsbx.com/voice.ogg?oh=signed" } },
    "att-webhook"
  );
  assert.equal(att.type, "AUDIO");
  assert.equal(att.mimeType, "audio/ogg");
  assert.equal(att.name, "Tin nhắn thoại");
});

test("audio proxy only allows signed Meta CDN hosts", () => {
  assert.equal(isAllowedFacebookCdnUrl("https://cdn.fbsbx.com/voice.ogg?oh=x"), true);
  assert.equal(isAllowedFacebookCdnUrl("https://scontent.xx.fbcdn.net/voice.ogg?oh=x"), true);
  assert.equal(isAllowedFacebookCdnUrl("https://cdn.fbsbx.com.evil.example/voice.ogg"), false);
  assert.equal(isAllowedFacebookCdnUrl("http://cdn.fbsbx.com/voice.ogg"), false);
  assert.equal(isAllowedFacebookCdnUrl("https://user:pass@cdn.fbsbx.com/voice.ogg"), false);
});
