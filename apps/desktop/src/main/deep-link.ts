import type { AppLink } from "@repo/sdk/electron-bridge";
import {
  type AppLinkChannel,
  AppLinkCodec,
  type AppLinkKind,
} from "@repo/server-contract/app-link";

const MAX_LINK_LENGTH = 2048;

const OPEN = "open";

export type DeepLink =
  | { route: typeof OPEN }
  | { route: AppLinkKind; server: string; token: string }
  | { route: "doc"; server: string; taskId: string; path: string };

function isBareOpen(raw: string, scheme: string): boolean {
  if (raw.length > MAX_LINK_LENGTH || !URL.canParse(raw)) {
    return false;
  }
  const url = new URL(raw);
  return (
    url.protocol === `${scheme}:` &&
    url.host === OPEN &&
    (url.pathname === "" || url.pathname === "/") &&
    url.search === "" &&
    url.hash === "" &&
    url.username === "" &&
    url.password === ""
  );
}

export function parseDeepLink(
  raw: string,
  channel: AppLinkChannel,
): DeepLink | null {
  const codec = new AppLinkCodec(channel);
  if (isBareOpen(raw, codec.scheme)) {
    return { route: OPEN };
  }
  const doc = codec.parseDoc(raw);
  if (doc !== null) {
    const { kind, ...fields } = doc;
    return { route: kind, ...fields };
  }
  const link = codec.parse(raw);
  return link === null
    ? null
    : { route: link.kind, server: link.server, token: link.token };
}

export function appLinkOf(link: DeepLink): AppLink | null {
  if (link.route === OPEN) {
    return null;
  }
  const { route, ...fields } = link;
  return "token" in fields
    ? { kind: route === "reset" ? "reset" : "join", ...fields }
    : { kind: "doc", ...fields };
}

export function deepLinkOf(data: unknown): string | null {
  const deepLink: unknown =
    typeof data === "object" && data !== null
      ? Reflect.get(data, "deepLink")
      : null;
  return typeof deepLink === "string" ? deepLink : null;
}
