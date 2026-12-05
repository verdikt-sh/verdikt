import type { ServerConnection } from "@repo/sdk";
import type { DocAppLink } from "@repo/sdk/electron-bridge";

import { cleared, PANEL_KEYS, type PanelSearch } from "~/lib/panel-search";
import { awaitArrival, linkedPanel } from "~/lib/task-panels";

export type DocLink = Omit<DocAppLink, "kind"> & { schemeless?: true };

type OtherOrganisation = { kind: "other-organisation" };

export type DocLinkOutcome =
  | { kind: "solo" }
  | OtherOrganisation
  | { kind: "paused" }
  | { kind: "not-found" }
  | DocLinkFound;

export type DocLinkTarget =
  | Exclude<DocLinkOutcome, OtherOrganisation>
  | "pending"
  | "unreadable";

export type DocLinkFound = {
  kind: "found";
  owner: { name: string } | null;
  taskTitle: string;
};

type LinkState = { connection: ServerConnection | null; paused: boolean };

const MAX_DOC_URL_LENGTH = 2048;

const DOC_PAGE = /^\/d\/([^/]+)\/(.+)$/u;

const DOC_PAGE_MARK = "/d/";

const HTTP_SCHEMES = ["https://", "http://"];

const SCHEME_MARK = "://";

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu;

const DOCUMENT_PATH_MAX = 1024;

const DOCUMENT_EXTENSION = /\.(?:md|html)$/iu;

const PERCENT_ENCODED = /%(?:2e|2f|5c|00)/iu;

const FIRST_PRINTABLE = 0x20;

const DELETE = 0x7f;

function hasControlCharacter(path: string): boolean {
  for (let index = 0; index < path.length; index += 1) {
    const code = path.charCodeAt(index);
    if (code < FIRST_PRINTABLE || code === DELETE) {
      return true;
    }
  }
  return false;
}

function isPlainSegment(segment: string): boolean {
  return segment !== "" && segment !== "." && segment !== "..";
}

function isDocumentPath(path: string): boolean {
  return (
    path !== "" &&
    path.length <= DOCUMENT_PATH_MAX &&
    !path.startsWith("/") &&
    !path.includes("\\") &&
    !hasControlCharacter(path) &&
    !PERCENT_ENCODED.test(path) &&
    path.split("/").every(isPlainSegment) &&
    DOCUMENT_EXTENSION.test(path)
  );
}

function docPageOf(link: DocLink): string {
  const path = link.path.split("/").map(encodeURIComponent).join("/");
  return `/d/${encodeURIComponent(link.taskId)}/${path}`;
}

export function buildDocUrl(link: DocLink): string | null {
  const url = `${link.server}${docPageOf(link)}`;
  return url.length > MAX_DOC_URL_LENGTH ? null : url;
}

function decodedSegment(segment: string): string | null {
  try {
    const decoded = decodeURIComponent(segment);
    return decoded.includes("/") ? null : decoded;
  } catch {
    return null;
  }
}

function documentPathOf(encoded: string): string | null {
  const segments = encoded.split("/").map(decodedSegment);
  if (segments.includes(null)) {
    return null;
  }
  const path = segments.join("/");
  return isDocumentPath(path) ? path : null;
}

function withScheme(raw: string): string | null {
  if (HTTP_SCHEMES.some((scheme) => raw.startsWith(scheme))) {
    return raw;
  }
  return raw.includes(SCHEME_MARK) ? null : `https://${raw}`;
}

export function parseDocUrl(text: string): DocLink | null {
  if (!text.includes(DOC_PAGE_MARK)) {
    return null;
  }
  const raw = text.trim();
  const full = withScheme(raw);
  if (full === null || full.length > MAX_DOC_URL_LENGTH) {
    return null;
  }
  const url = URL.parse(full);
  if (
    url === null ||
    url.href !== full ||
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username !== "" ||
    url.password !== "" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    return null;
  }
  const [, taskId = "", encodedPath = ""] = DOC_PAGE.exec(url.pathname) ?? [];
  const path = documentPathOf(encodedPath);
  if (!UUID.test(taskId) || path === null) {
    return null;
  }
  const link = { server: url.origin, taskId, path };
  return full === raw ? link : { ...link, schemeless: true };
}

function isMine(link: DocLink, connection: ServerConnection): boolean {
  return link.schemeless === true
    ? link.server === `https://${connection.server.host}`
    : link.server === connection.server.origin;
}

export function refusalOf(
  link: DocLink,
  { connection, paused }: LinkState,
): DocLinkOutcome | null {
  if (connection === null) {
    return { kind: "solo" };
  }
  if (paused) {
    return { kind: "paused" };
  }
  if (!isMine(link, connection)) {
    return { kind: "other-organisation" };
  }
  return null;
}

export function docLinkArrival(link: DocLink, found: DocLinkFound) {
  awaitArrival({ taskId: link.taskId, path: link.path });
  return {
    to:
      found.owner === null
        ? ("/tasks/$taskId" as const)
        : ("/board/tasks/$taskId" as const),
    params: { taskId: link.taskId },
    search: <Search extends PanelSearch>(previous: Search) => ({
      ...previous,
      ...cleared(PANEL_KEYS),
      ...linkedPanel(link.taskId, link.path),
    }),
  };
}
