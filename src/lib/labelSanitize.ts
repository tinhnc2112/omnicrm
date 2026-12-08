// Sanitize the user-editable SPX label template. The template is rendered
// in a sandboxed iframe, but sanitize anyway (defense in depth): no
// scripts, event handlers, dangerous URLs or external CSS loads, while
// keeping layout tags/styles, tables and inline SVG barcodes printable.

const BLOCKED_TAGS = [
  "script", "iframe", "object", "embed", "link", "meta", "base", "form",
  "input", "button", "textarea", "select", "option", "frame", "frameset",
  "applet", "audio", "video", "source", "track", "title", "noscript",
  "template", "slot", "canvas",
];

export const MAX_LABEL_TEMPLATE_BYTES = 100 * 1024;

export function sanitizeLabelHtml(html: string): string {
  let out = String(html || "").slice(0, MAX_LABEL_TEMPLATE_BYTES);
  // Drop blocked elements including their content where they have any.
  for (const tag of BLOCKED_TAGS) {
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}\\s*>`, "gi"), "");
    out = out.replace(new RegExp(`</?${tag}\\b[^>]*/?>`, "gi"), "");
  }
  // Strip event handlers and srcdoc/formaction-style attributes.
  out = out.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(/\s(?:srcdoc|formaction|xlink:href)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  // Dangerous URL schemes in href/src/action.
  out = out.replace(
    /\s(href|src|action)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (whole, attr: string, _q: string, dq?: string, sq?: string, bare?: string) => {
      const value = (dq ?? sq ?? bare ?? "").trim().toLowerCase().replace(/[\u0000-\u0020]/g, "");
      if (
        value.startsWith("javascript:") ||
        value.startsWith("vbscript:") ||
        value.startsWith("data:text/html") ||
        value.startsWith("data:image/svg+xml")
      ) {
        return "";
      }
      return whole;
    }
  );
  // CSS: no external loads or script-bearing constructs, in <style> or
  // inline style attributes.
  out = out.replace(/@import[^;]+;/gi, "");
  out = out.replace(/url\s*\([^)]*\)/gi, "");
  out = out.replace(/expression\s*\([^)]*\)/gi, "");
  out = out.replace(/-moz-binding\s*:[^;}]+/gi, "");
  out = out.replace(/behavior\s*:[^;}]+/gi, "");
  return out;
}
