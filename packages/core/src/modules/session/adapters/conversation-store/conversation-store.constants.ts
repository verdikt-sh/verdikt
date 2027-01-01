import { randomUUID } from "node:crypto";
import { basename, dirname, join, relative, sep } from "node:path";

import type { AgentSidePlace } from "@repo/core/modules/agent-provider/agent-provider.service";
import type { ConversationPlace } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  CONVERSATION_SIDE_FILE_LARGEST_BYTES,
  CONVERSATION_SIDE_FILES_LARGEST_BYTES,
  CONVERSATION_SIDE_FILES_MAX,
  isSideFilePath,
} from "@repo/server-contract/conversations.contract";

const MIB = 1024 * 1024;

const KEPT_NAME_BYTES = 200;

const ASIDE_ID_LENGTH = 12;

export interface ConversationStoreLimits {
  conversationBytes: number;
  sideFileBytes: number;
  besideBytes: number;
  besideFiles: number;
}

export const CONVERSATION_STORE_LIMITS: ConversationStoreLimits = {
  conversationBytes: 256 * MIB,
  sideFileBytes: CONVERSATION_SIDE_FILE_LARGEST_BYTES,
  besideBytes: CONVERSATION_SIDE_FILES_LARGEST_BYTES,
  besideFiles: CONVERSATION_SIDE_FILES_MAX,
};

export const TOOL_RESULTS_FOLDER = "tool-results";

export interface ConversationSource {
  conversationId: string;
  file: string;
  size: number;
  mtimeMs: number;
}

export function besideOf(place: ConversationPlace): string {
  return join(dirname(place.file), place.conversationId);
}

export function asideSuffix(): string {
  return `.aside-${randomUUID()}`;
}

export function asideOf(file: string): string {
  const name = Buffer.from(basename(file)).subarray(0, KEPT_NAME_BYTES);
  return join(
    dirname(file),
    `${name.toString("utf8")}.aside-${randomUUID().slice(0, ASIDE_ID_LENGTH)}`,
  );
}

export function leavingNameOf(
  file: string,
  { leavingId, index }: { leavingId: string; index: number },
): string {
  const id = leavingId.slice(-ASIDE_ID_LENGTH);
  return join(dirname(file), `.leaving-${id}-${String(index)}`);
}

export interface SideSource {
  size: number;
  mtimeMs: number;
}

export interface SideCandidate {
  path: string;
  size: number;
}

interface WithinLimits<Side> {
  limits: ConversationStoreLimits;
  isOnlyHere: (side: Side) => boolean;
}

export function withinLimits<Side extends SideCandidate>(
  sides: readonly Side[],
  { limits, isOnlyHere }: WithinLimits<Side>,
): { kept: Side[]; tooLarge: Side[] } {
  const kept: Side[] = [];
  const tooLarge: Side[] = [];
  let bytes = 0;
  for (const side of sides) {
    const fits =
      isOnlyHere(side) ||
      (side.size <= limits.sideFileBytes &&
        kept.length < limits.besideFiles &&
        bytes + side.size <= limits.besideBytes);
    if (fits) {
      kept.push(side);
      bytes += side.size;
    } else {
      tooLarge.push(side);
    }
  }
  return { kept, tooLarge };
}

export function sidePathOf(place: AgentSidePlace, inside: string): string {
  return `${place.name}/${inside.split(sep).join("/")}`;
}

export function isLeftOut(place: AgentSidePlace, inside: string): boolean {
  return place.leftOut.some((ending) => inside.endsWith(ending));
}

export function neededOf(places: readonly AgentSidePlace[]): string[] {
  return places.flatMap((place) =>
    place.needed.map((name) => sidePathOf(place, name)),
  );
}

export function targetOf(
  places: readonly AgentSidePlace[],
  path: string,
): { file: string; isDatabase: boolean } | null {
  const place = places.find(({ name }) => path.startsWith(`${name}/`)) ?? null;
  if (place === null || !isSideFilePath(path)) {
    return null;
  }
  const inside = path.slice(place.name.length + 1);
  const file = join(place.folder, ...inside.split("/"));
  return isLeftOut(place, inside) ||
    relative(place.folder, file).startsWith("..")
    ? null
    : { file, isDatabase: place.databases.includes(inside) };
}

export function namesMentionedIn(value: string, as: RegExp): string[] {
  return [...value.matchAll(as)].flatMap(({ groups }) =>
    groups?.name === undefined ? [] : [groups.name],
  );
}

export function isUnchanged(
  kept: ConversationSource | null,
  source: ConversationSource,
): boolean {
  return (
    kept !== null &&
    kept.conversationId === source.conversationId &&
    kept.file === source.file &&
    kept.size === source.size &&
    kept.mtimeMs === source.mtimeMs
  );
}
