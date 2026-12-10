// Fetch with manual redirect handling for the voice-message proxy.
//
// `redirect: "follow"` would let a poisoned CDN URL bounce the server
// into an internal address before any post-hoc `response.url` check
// runs — the SSRF request has already happened by then. Here every
// redirect target is resolved and checked against the allowlist
// BEFORE it is fetched.

export interface AllowedFetchOptions {
  method?: "GET" | "HEAD";
  headers?: Record<string, string>;
  isAllowedUrl: (url: string) => boolean;
  fetchImpl?: typeof fetch;
  maxRedirects?: number;
  timeoutMs?: number;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export async function fetchWithAllowedRedirects(
  initialUrl: string,
  options: AllowedFetchOptions
): Promise<Response | null> {
  const fetchImpl = options.fetchImpl || fetch;
  const maxRedirects = options.maxRedirects ?? 3;
  let url = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!options.isAllowedUrl(url)) return null;
    const response = await fetchImpl(url, {
      method: options.method || "GET",
      headers: options.headers,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
    });
    if (!REDIRECT_STATUSES.has(response.status)) return response;

    const location = response.headers.get("location");
    await response.body?.cancel().catch(() => {});
    if (!location || hop === maxRedirects) return null;
    let next: string;
    try {
      next = new URL(location, url).toString();
    } catch {
      return null;
    }
    // Checked again at the top of the loop, before any request is made.
    if (!options.isAllowedUrl(next)) return null;
    url = next;
  }
  return null;
}
