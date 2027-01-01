import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, link, mkdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";

import { isTaken } from "@repo/core/libs/fs/fs-errors";
import type { AgentSidePlace } from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  exists,
  FILE_MODE,
  filesUnder,
  gunzipTo,
  regularFile,
  type Source,
  type SourceFile,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-files.client";
import {
  besideOf,
  type ConversationStoreLimits,
  isLeftOut,
  namesMentionedIn,
  neededOf,
  sidePathOf,
  targetOf,
  TOOL_RESULTS_FOLDER,
  withinLimits,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.constants";
import type {
  ConversationPlace,
  LeftBehind,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import type {
  KeptBeside,
  KeptSide,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.schema";
import {
  databaseSource,
  setCompanionsAside,
  snapshotTo,
  valuesIn,
} from "@repo/core/modules/session/adapters/conversation-store/sqlite-snapshot.client";

const COMPRESSED = ".gz";

const SNAPSHOTS = ".snapshots";

type Beside = Omit<KeptBeside, "conversation">;

interface FoundSide {
  path: string;
  from: string;
  size: number;
  source: Source;
  isDatabase: boolean;
}

interface Written {
  bytes: number;
  stored: number;
  hash: string;
}

export interface SidesOf {
  places: readonly AgentSidePlace[];
  target: string;
  limits: ConversationStoreLimits;
  previous: { folder: string; beside: Beside | null } | null;
}

export async function gzipHashedTo(from: string, to: string): Promise<Written> {
  await mkdir(dirname(to), { recursive: true });
  const digest = createHash("sha256");
  let bytes = 0;
  await pipeline(
    createReadStream(from),
    async function* counted(source: AsyncIterable<Buffer>) {
      for await (const piece of source) {
        digest.update(piece);
        bytes += piece.length;
        yield piece;
      }
    },
    createGzip(),
    createWriteStream(to, { mode: FILE_MODE }),
  );
  return { bytes, stored: (await stat(to)).size, hash: digest.digest("hex") };
}

export async function linkOrCopy(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  try {
    await link(from, to);
  } catch {
    await copyFile(from, to);
  }
}

export async function* gunzipped(file: string): AsyncGenerator<Uint8Array> {
  const source = createReadStream(file);
  const raw = createGunzip();
  source.on("error", (error) => raw.destroy(error));
  raw.on("close", () => source.destroy());
  yield* source.pipe(raw);
}

export function storedSide(copy: string, path: string): string {
  return join(copy, ...`${path}${COMPRESSED}`.split("/"));
}

function isSame(one: Source, other: Source): boolean {
  return one.size === other.size && one.mtimeMs === other.mtimeMs;
}

export class SideKeeping {
  private readonly leftBehind = new Map<string, LeftBehind>();
  private readonly known: Map<string, KeptSide>;
  private mentioned: string[] = [];
  private chosen: (FoundSide | KeptSide)[] = [];

  public constructor(private readonly of: SidesOf) {
    this.known = new Map(
      of.previous?.beside?.files.map((side) => [side.path, side]) ?? [],
    );
  }

  public async look(): Promise<"changed" | "unchanged"> {
    const found = await this.found();
    const live = new Set(found.map(({ path }) => path));
    await this.learnLegacy(live);
    const needed = new Set(neededOf(this.of.places));
    const carried = [...this.known.values()].filter(
      ({ path }) => !live.has(path) && this.isPlaced(path),
    );
    const { kept, tooLarge } = withinLimits(
      [
        ...carried.map((side) => ({ ...side, size: side.bytes })),
        ...found.toSorted(
          (one, other) =>
            Number(needed.has(other.path)) - Number(needed.has(one.path)) ||
            (one.path < other.path ? -1 : 1),
        ),
      ],
      { limits: this.of.limits, isOnlyHere: ({ path }) => !live.has(path) },
    );
    tooLarge.forEach(({ path }) => this.leftBehind.set(path, "too-large"));
    this.chosen = kept;
    return this.isAsBefore(kept) ? "unchanged" : "changed";
  }

  public async write(): Promise<Beside> {
    const files: KeptSide[] = [];
    for (const side of this.chosen) {
      files.push(
        "from" in side ? await this.copied(side) : await this.linked(side),
      );
    }
    await rm(join(this.of.target, SNAPSHOTS), { recursive: true, force: true });
    return {
      files,
      folders: Object.fromEntries(
        this.of.places.map(({ name, folder }) => [name, folder]),
      ),
      mentioned: this.mentioned,
      leftBehind: this.left(),
    };
  }

  private async learnLegacy(live: ReadonlySet<string>): Promise<void> {
    const { previous } = this.of;
    if (previous?.beside !== null) {
      return;
    }
    for (const side of await legacySides(previous.folder)) {
      if (!live.has(side.path)) {
        this.known.set(side.path, side);
      }
    }
  }

  private isPlaced(path: string): boolean {
    return targetOf(this.of.places, path) !== null;
  }

  private left(): Beside["leftBehind"] {
    return [...this.leftBehind].map(([path, why]) => ({ path, why }));
  }

  private isAsBefore(
    kept: readonly { path: string; source: Source }[],
  ): boolean {
    const before = this.of.previous?.beside ?? null;
    return (
      before !== null &&
      kept.length === before.files.length &&
      JSON.stringify(this.left()) === JSON.stringify(before.leftBehind) &&
      kept.every(({ path, source }) => {
        const known = this.known.get(path) ?? null;
        return known !== null && isSame(known.source, source);
      })
    );
  }

  private async copied(side: FoundSide): Promise<KeptSide> {
    const known = this.known.get(side.path) ?? null;
    if (known !== null && isSame(known.source, side.source)) {
      return this.linked(known);
    }
    const written = await gzipHashedTo(
      side.from,
      storedSide(this.of.target, side.path),
    );
    return {
      ...written,
      path: side.path,
      isDatabase: side.isDatabase,
      source: side.source,
    };
  }

  private async linked({
    path,
    bytes,
    stored,
    hash,
    isDatabase,
    source,
  }: KeptSide): Promise<KeptSide> {
    if (this.of.previous !== null) {
      await linkOrCopy(
        storedSide(this.of.previous.folder, path),
        storedSide(this.of.target, path),
      );
    }
    return { path, bytes, stored, hash, isDatabase, source };
  }

  private async found(): Promise<FoundSide[]> {
    const found: FoundSide[] = [];
    for (const place of this.of.places) {
      if (place.mentioned === null) {
        found.push(...(await this.foundIn(place)));
      }
    }
    for (const place of this.of.places) {
      if (place.mentioned !== null) {
        found.push(...(await this.mentionedIn(place, found)));
      }
    }
    return found;
  }

  private async foundIn(place: AgentSidePlace): Promise<FoundSide[]> {
    const found: FoundSide[] = [];
    const under = await this.lookedUnder(place);
    for (const { path: from, relativePath, ...source } of under) {
      const path = sidePathOf(place, relativePath);
      if (isLeftOut(place, relativePath)) {
        continue;
      }
      if (targetOf(this.of.places, path) === null) {
        this.leftBehind.set(path, "unreadable");
      } else if (place.databases.includes(relativePath)) {
        const side = await this.snapshotOf(from, path);
        found.push(...(side === null ? [] : [side]));
      } else {
        found.push({
          path,
          from,
          size: source.size,
          source,
          isDatabase: false,
        });
      }
    }
    return found;
  }

  private async lookedUnder(place: AgentSidePlace): Promise<SourceFile[]> {
    try {
      const { files, others } = await filesUnder(place.folder);
      for (const other of others.filter((each) => !isLeftOut(place, each))) {
        this.leftBehind.set(sidePathOf(place, other), "unreadable");
      }
      return files;
    } catch {
      this.leftBehind.set(place.name, "unreadable");
      return [];
    }
  }

  private async snapshotOf(
    from: string,
    path: string,
  ): Promise<FoundSide | null> {
    const source = await databaseSource(from);
    if (source === null) {
      return null;
    }
    const known = this.known.get(path) ?? null;
    if (known !== null && isSame(known.source, source)) {
      return { path, from, size: known.bytes, source, isDatabase: true };
    }
    if (source.size > this.of.limits.sideFileBytes) {
      this.leftBehind.set(path, "too-large");
      return null;
    }
    const folder = join(this.of.target, SNAPSHOTS);
    const snapshot = join(folder, `${randomUUID()}.sqlite`);
    try {
      await mkdir(folder, { recursive: true });
      const size = await snapshotTo(from, snapshot);
      return { path, from: snapshot, size, source, isDatabase: true };
    } catch {
      this.leftBehind.set(path, "unreadable");
      return null;
    }
  }

  private async mentionedIn(
    place: AgentSidePlace,
    found: readonly FoundSide[],
  ): Promise<FoundSide[]> {
    const { mentioned } = place;
    const database =
      found.find(({ path }) => path === mentioned?.database) ?? null;
    if (mentioned === null || database === null) {
      return [];
    }
    const known = this.known.get(database.path) ?? null;
    const names =
      known !== null && isSame(known.source, database.source)
        ? (this.of.previous?.beside?.mentioned ?? [])
        : this.namesIn(database.from, mentioned.as);
    this.mentioned = [...names];
    const sides: FoundSide[] = [];
    for (const name of names) {
      const path = sidePathOf(place, name);
      const from = targetOf(this.of.places, path)?.file ?? null;
      const source = from === null ? null : await regularFile(from);
      if (from !== null && source === null && (await exists(from))) {
        this.leftBehind.set(path, "unreadable");
      }
      if (from !== null && source !== null) {
        sides.push({
          path,
          from,
          size: source.size,
          source,
          isDatabase: false,
        });
      }
    }
    return sides;
  }

  private namesIn(database: string, as: RegExp): string[] {
    const names = new Set<string>();
    for (const value of valuesIn(database)) {
      const text = Buffer.from(value).toString("latin1");
      namesMentionedIn(text, as).forEach((name) => names.add(name));
    }
    return [...names].toSorted();
  }
}

async function countedIn(
  file: string,
): Promise<{ bytes: number; hash: string }> {
  const digest = createHash("sha256");
  let bytes = 0;
  for await (const piece of gunzipped(file)) {
    digest.update(piece);
    bytes += piece.length;
  }
  return { bytes, hash: digest.digest("hex") };
}

async function legacySides(copy: string): Promise<KeptSide[]> {
  const sides: KeptSide[] = [];
  for (const path of await sidePathsIn(copy, null)) {
    const file = storedSide(copy, path);
    const { bytes, hash } = await countedIn(file);
    sides.push({
      path,
      bytes,
      hash,
      stored: (await stat(file)).size,
      isDatabase: false,
      source: { size: bytes, mtimeMs: 0 },
    });
  }
  return sides;
}

function legacyFolders(place: ConversationPlace): Record<string, string> {
  return {
    [TOOL_RESULTS_FOLDER]: join(besideOf(place), TOOL_RESULTS_FOLDER),
  };
}

export async function legacyBeside(
  place: ConversationPlace,
  { copy, conversation }: { copy: string; conversation: string },
): Promise<KeptBeside> {
  return {
    conversation: { bytes: (await countedIn(conversation)).bytes },
    files: await legacySides(copy),
    folders: legacyFolders(place),
    mentioned: [],
    leftBehind: [],
  };
}

export async function sidePathsIn(
  copy: string,
  beside: Beside | null,
): Promise<string[]> {
  return beside === null
    ? (await filesUnder(join(copy, TOOL_RESULTS_FOLDER))).files.map(
        ({ relativePath }) =>
          `${TOOL_RESULTS_FOLDER}/${relativePath.slice(0, -COMPRESSED.length)}`,
      )
    : beside.files.map(({ path }) => path);
}

export async function missingNeeded(
  places: readonly AgentSidePlace[],
  held: ReadonlySet<string>,
): Promise<boolean> {
  for (const path of neededOf(places)) {
    const target = targetOf(places, path);
    if (!held.has(path) && (target === null || !(await exists(target.file)))) {
      return true;
    }
  }
  return false;
}

export async function putSideBack(
  path: string,
  {
    places,
    write,
  }: {
    places: readonly AgentSidePlace[];
    write: (to: string) => Promise<void>;
  },
): Promise<void> {
  const target = targetOf(places, path);
  if (target === null || (await exists(target.file))) {
    return;
  }
  if (target.isDatabase) {
    await setCompanionsAside(target.file);
  }
  try {
    await write(target.file);
  } catch (error) {
    if (!isTaken(error)) {
      throw error;
    }
  }
}

export function putKeptSideBack(
  { copy, path }: { copy: string; path: string },
  places: readonly AgentSidePlace[],
): Promise<void> {
  return putSideBack(path, {
    places,
    write: (to) => gunzipTo(storedSide(copy, path), to),
  });
}
