import type { AccessAppLink } from "@repo/sdk/electron-bridge";

import { parseServerPageUrl } from "~/lib/server-page-url";

const INVITE_PAGE = /^\/invite\/([A-Za-z0-9_-]{43})$/u;

export function parseInviteLink(text: string): AccessAppLink | null {
  const url = parseServerPageUrl(text.trim());
  const [, token] = INVITE_PAGE.exec(url?.pathname ?? "") ?? [];
  return url === null || token === undefined
    ? null
    : { kind: "join", server: url.origin, token };
}
