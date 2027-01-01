import { createHash } from "node:crypto";

import type { AgentSidePlace } from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  type ConversationStoreLimits,
  isLeftOut,
  namesMentionedIn,
  sidePathOf,
  withinLimits,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.constants";
import type {
  KeptSideFile,
  LeftBehind,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";

export function sizeOf(content: string): number {
  return Buffer.byteLength(content);
}

export interface MemoryFile {
  content: string;
  mtimeMs: number;
  link: boolean;
}

export interface MemorySide {
  from: string;
  content: string;
  mtimeMs: number;
  isDatabase: boolean;
}

type Sides = ReadonlyMap<string, MemorySide>;

type Files = ReadonlyMap<string, MemoryFile>;

export interface MemoryCopy {
  conversationId: string;
  file: string;
  size: number;
  mtimeMs: number;
  conversation: string;
  beside: Map<string, MemorySide>;
  leftBehind: { path: string; why: LeftBehind }[];
  order: number;
  copiedAt: number;
  bytes: number;
}

export function isSameBeside(before: Sides | null, beside: Sides): boolean {
  return (
    before?.size === beside.size &&
    [...beside].every(
      ([path, { mtimeMs }]) => before.get(path)?.mtimeMs === mtimeMs,
    )
  );
}

function sidesIn(
  files: Files,
  places: readonly AgentSidePlace[],
): { found: Map<string, MemorySide>; linked: string[] } {
  const found = new Map<string, MemorySide>();
  const linked: string[] = [];
  for (const place of places) {
    const names =
      place.mentioned === null
        ? null
        : new Set(
            namesMentionedIn(
              found.get(place.mentioned.database)?.content ?? "",
              place.mentioned.as,
            ),
          );
    for (const [from, { content, mtimeMs, link }] of files) {
      const inside = from.slice(place.folder.length + 1);
      if (
        from.startsWith(`${place.folder}/`) &&
        !isLeftOut(place, inside) &&
        names?.has(inside) !== false
      ) {
        if (link) {
          linked.push(sidePathOf(place, inside));
          continue;
        }
        found.set(sidePathOf(place, inside), {
          from,
          content,
          mtimeMs,
          isDatabase: place.databases.includes(inside),
        });
      }
    }
  }
  return { found, linked };
}

export function hashOf(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

export function keptSidesOf(beside: Sides): KeptSideFile[] {
  return [...beside].map(([path, { content, isDatabase, mtimeMs }]) => {
    const size = Buffer.byteLength(content);
    return {
      path,
      bytes: size,
      hash: hashOf(content),
      isDatabase,
      source: { size, mtimeMs },
    };
  });
}

export function sidesToCopy(
  files: Files,
  {
    places,
    before,
    limits,
  }: {
    places: readonly AgentSidePlace[];
    before: Sides | null;
    limits: ConversationStoreLimits;
  },
): {
  beside: Map<string, MemorySide>;
  leftBehind: { path: string; why: LeftBehind }[];
} {
  const { found, linked } = sidesIn(files, places);
  const live = new Set(found.keys());
  const onlyHere = [...(before ?? [])].filter(([path]) => !live.has(path));
  const { kept, tooLarge } = withinLimits(
    [...onlyHere, ...found].map(([path, side]) => ({
      path,
      side,
      size: Buffer.byteLength(side.content),
    })),
    { limits, isOnlyHere: ({ path }) => !live.has(path) },
  );
  return {
    beside: new Map(kept.map(({ path, side }) => [path, side])),
    leftBehind: [
      ...linked.map((path) => ({ path, why: "unreadable" as const })),
      ...tooLarge.map(({ path }) => ({ path, why: "too-large" as const })),
    ],
  };
}
