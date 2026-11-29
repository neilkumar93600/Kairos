const BASE = "http://kairos.invalid";

/**
 * The ?next= target after sign-in, limited to this site. Parsed with URL rather than a regex: browsers strip tabs and
 * newlines from URLs, so "/\t/evil.com" would pass a "starts with one slash" check and still leave the site.
 */
export function safeNext(raw: string | null | undefined, fallback = "/dashboard"): string {
  if (!raw || !raw.startsWith("/")) return fallback;
  try {
    const url = new URL(raw, BASE);
    // Dot segments can resolve to a "//host" path ("/.//evil.com"), which a router reads as another site.
    return url.origin === BASE && !url.pathname.startsWith("//") ? `${url.pathname}${url.search}${url.hash}` : fallback;
  } catch {
    return fallback;
  }
}
