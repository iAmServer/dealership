/** Query parameters that only track visits; they never change a page's content. */
const TRACKING_PARAM = /^(utm_\w+|gclid|fbclid|msclkid|mc_cid|mc_eid|_ga|_gl|ref)$/i;

/**
 * One spelling per page, so the same page is never crawled twice: http(s) only,
 * lowercase host, no fragment, default port or tracking parameters, sorted query,
 * and no trailing slash except on the root. Returns undefined for anything else
 * (mailto:, tel:, javascript:, malformed).
 */
export function normalizeUrl(href: string, base?: string): string | undefined {
  let url: URL;
  try {
    url = new URL(href.trim(), base);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
  url.hash = '';
  url.username = '';
  url.password = '';
  url.hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  for (const key of [...url.searchParams.keys()])
    if (TRACKING_PARAM.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  url.pathname = url.pathname.replace(/\/{2,}/g, '/');
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
  return url.toString();
}

/** `example.com` allows `example.com` and its subdomains (`www.example.com`), nothing else. */
export function isAllowedHost(url: string, allowedDomains: readonly string[]): boolean {
  const host = new URL(url).hostname;
  return allowedDomains.some((domain) => {
    const allowed = domain.toLowerCase().replace(/^\*?\./, '');
    return host === allowed || host.endsWith(`.${allowed}`);
  });
}
