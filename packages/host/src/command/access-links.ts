import { mistyped } from "@repo/host/command/command-refusal";
import { MAX_SERVER_PAGE_URL_LENGTH } from "@repo/sdk/doc-url";
import type { AccessAppLink } from "@repo/sdk/electron-bridge";

const LINK_PAGE = /^\/(invite|reset)\/([\w-]{1,128})$/u;
const PROTOCOLS: ReadonlySet<string> = new Set(["https:", "http:"]);

export function accessLinkIn(text: string): AccessAppLink {
  const full = text.trim();
  const url = full.length > MAX_SERVER_PAGE_URL_LENGTH ? null : URL.parse(full);
  const [, page, token] = LINK_PAGE.exec(url?.pathname ?? "") ?? [];
  if (
    url === null ||
    token === undefined ||
    !PROTOCOLS.has(url.protocol) ||
    url.username !== "" ||
    url.password !== "" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    throw mistyped(
      "This is no link to an organization. It looks like https://<server>/invite/<code>.",
      "verdikt help organization join",
    );
  }
  return {
    kind: page === "invite" ? "join" : "reset",
    server: url.origin,
    token,
  };
}
