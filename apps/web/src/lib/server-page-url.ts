import { MAX_SERVER_PAGE_URL_LENGTH } from "@repo/sdk/doc-url";

const HTTP_PROTOCOLS: ReadonlySet<string> = new Set(["https:", "http:"]);

export function parseServerPageUrl(full: string): URL | null {
  if (full.length > MAX_SERVER_PAGE_URL_LENGTH) {
    return null;
  }
  const url = URL.parse(full);
  if (
    url === null ||
    url.href !== full ||
    !HTTP_PROTOCOLS.has(url.protocol) ||
    url.username !== "" ||
    url.password !== "" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    return null;
  }
  return url;
}
