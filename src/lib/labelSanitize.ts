// Sanitize the user-editable SPX label template. The template is rendered
// in a sandboxed iframe, but sanitize anyway (defense in depth): no
// scripts, event handlers, dangerous URLs or external CSS loads, while
// keeping layout tags/styles, tables and inline SVG barcodes printable.

const BLOCKED_TAGS = [
  "script", "iframe", "object", "embed", "link", "meta", "base", "form",
  "input", "button", "textarea", "select", "option", "frame", "frameset",
  "applet", "audio", "video", "source", "track", "title", "noscript",
  "template", "slot", "canvas",
  // SVG/MathML active content: animation can rewrite href after load
  // (<animate attributeName="href" values="javascript:...">), <set> does
  // the same, <handler> carries script, and <foreignObject> embeds HTML
  // inside SVG where HTML-oriented checks are easier to bypass.
  "animate", "animateTransform", "animateMotion", "animateColor", "set",
  "handler", "foreignObject", "maction", "annotation-xml",
];

export const MAX_LABEL_TEMPLATE_BYTES = 100 * 1024;

// Decode HTML entities (numeric, hex and the handful of named ones that
// can hide a URL scheme) so entity-encoded payloads such as
// href="&#106;avascript:..." or "java&#9;script:..." are checked in the
// form the browser will actually use.
function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) =>
      String.fromCodePoint(Math.min(parseInt(hex, 16) || 0, 0x10ffff))
    )
    .replace(/&#(\d+);?/g, (_m, dec: string) =>
      String.fromCodePoint(Math.min(parseInt(dec, 10) || 0, 0x10ffff))
    )
    .replace(/&(colon|tab|newline|sol|lpar|rpar|quot|apos|lt|gt|amp);/gi, (_m, name: string) => {
      const map: Record<string, string> = {
        colon: ":", tab: "\t", newline: "\n", sol: "/", lpar: "(", rpar: ")",
        quot: '"', apos: "'", lt: "<", gt: ">", amp: "&",
      };
      return map[name.toLowerCase()] || _m;
    });
}

function isDangerousUrl(raw: string): boolean {
  const value = decodeEntities(raw)
    .trim()
    .toLowerCase()
    .replace(/[\u0000-\u0020\u007f]/g, "");
  return (
    value.startsWith("javascript:") ||
    value.startsWith("vbscript:") ||
    value.startsWith("data:text/html") ||
    value.startsWith("data:image/svg+xml") ||
    value.startsWith("data:application/xhtml+xml")
  );
}

export function sanitizeLabelHtml(html: string): string {
  let out = String(html || "").slice(0, MAX_LABEL_TEMPLATE_BYTES);
  // Drop blocked elements including their content where they have any.
  for (const tag of BLOCKED_TAGS) {
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}\\s*>`, "gi"), "");
    out = out.replace(new RegExp(`</?${tag}\\b[^>]*/?>`, "gi"), "");
  }
  // Strip event handlers (including slash-separated forms such as
  // <svg/onload=...>) and other active attributes. srcset/imagesrcset can
  // load external or data:image/svg+xml resources even when src is clean,
  // so they go entirely; a printed label only needs src.
  out = out.replace(/[\s/]on\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(
    /[\s/](?:srcdoc|formaction|xlink:href|srcset|imagesrcset|poster|background|ping|manifest|data)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,
    ""
  );
  // SVG <image>/<use> hrefs only ever need same-document fragments on a
  // label; anything else (external load, javascript:) is dropped.
  out = out.replace(/<(image|use)\b[^>]*>/gi, (tagHtml: string) =>
    tagHtml.replace(
      /[\s/]href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi,
      (whole, _q: string, dq?: string, sq?: string, bare?: string) =>
        decodeEntities(dq ?? sq ?? bare ?? "").trim().startsWith("#") ? whole : ""
    )
  );
  // Dangerous URL schemes in href/src/action, after entity decoding.
  out = out.replace(
    /[\s/](href|src|action)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (whole, attr: string, _q: string, dq?: string, sq?: string, bare?: string) => {
      const value = dq ?? sq ?? bare ?? "";
      if (isDangerousUrl(value)) return "";
      return whole;
    }
  );
  // CSS: no external loads or script-bearing constructs, in <style> or
  // inline style attributes. Animation declarations are dropped too:
  // a printed label is static, and @keyframes/animation can smuggle
  // url() loads past a naive check.
  out = out.replace(/@import[^;]+;/gi, "");
  out = out.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/gi, "");
  out = out.replace(
    /(^|[;{"']\s*)(?:animation|transition)(?:-[a-z-]+)?\s*:[^;}"']+;?/gi,
    (_m, prefix: string) => prefix
  );
  out = out.replace(/url\s*\([^)]*\)/gi, "");
  out = out.replace(/expression\s*\([^)]*\)/gi, "");
  out = out.replace(/-moz-binding\s*:[^;}]+/gi, "");
  out = out.replace(/behavior\s*:[^;}]+/gi, "");
  return out;
}
