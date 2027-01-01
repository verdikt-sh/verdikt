import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

import { syncFolders } from "@repo/core/libs/fs/sync-folder";
import {
  copyNew,
  exists,
  regularFile,
  type Source,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-files.client";
import { missingNeeded } from "@repo/core/modules/session/adapters/conversation-store/conversation-sides.client";
import {
  asideOf,
  targetOf,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.constants";
import type {
  BroughtConversation,
  HeldOfProven,
  ProvenConversation,
  ProvenFile,
  ProvenPutBack,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  databaseSource,
  isUnreadable,
  setCompanionsAside,
  snapshotTo,
} from "@repo/core/modules/session/adapters/conversation-store/sqlite-snapshot.client";

interface Placed {
  proven: ProvenFile;
  file: string;
}

type MainHeld = "as-sent" | "went-on" | "other";

interface Hashed extends Source {
  bytes: number;
  hash: string;
}

async function hashOfStart(file: string, bytes: number): Promise<string> {
  const digest = createHash("sha256");
  if (bytes > 0) {
    const content: AsyncIterable<Buffer> = createReadStream(file, {
      end: bytes - 1,
    });
    for await (const piece of content) {
      digest.update(piece);
    }
  }
  return digest.digest("hex");
}

export class ProvenConversationClient {
  private readonly hashed = new Map<string, Hashed>();

  public constructor(private readonly checks: string) {}

  public async holds(proven: ProvenConversation): Promise<HeldOfProven> {
    const [main, ...beside] = this.placed(proven);
    if (main === undefined || (await regularFile(main.file)) === null) {
      return "nothing";
    }
    if (!(await this.isHeld(main))) {
      return "other";
    }
    const mainHeld = await this.mainHeld([main]);
    for (const side of beside) {
      if (!(await this.isHeld(side, mainHeld))) {
        return "other";
      }
    }
    return beside.length + 1 === proven.files.length ? "all" : "other";
  }

  public async putBack(
    { file, beside }: BroughtConversation,
    proven: ProvenConversation,
  ): Promise<ProvenPutBack> {
    const brought = new Map<string | null, string>([
      [null, file],
      ...beside.map((side): [string, string] => [side.path, side.file]),
    ]);
    const placed = this.placed(proven);
    const mainHeld = await this.mainHeld(placed);
    const wanted: Placed[] = [];
    for (const each of placed) {
      if (!(await this.isHeld(each, mainHeld))) {
        wanted.push(each);
      }
    }
    const lost = proven.files.flatMap(({ path }) =>
      path === null || targetOf(proven.place.beside, path) !== null
        ? []
        : [path],
    );
    for (const { proven: one } of wanted) {
      const from = brought.get(one.path) ?? null;
      if (from === null) {
        lost.push(one.path ?? "");
      } else if (!(await this.isAsSent(from, one))) {
        return { kind: "damaged" };
      }
    }
    const { beside: places } = proven.place;
    if (await missingNeeded(places, new Set(beside.map(({ path }) => path)))) {
      return { kind: "incomplete" };
    }
    for (const each of wanted.toReversed()) {
      const from = brought.get(each.proven.path) ?? null;
      if (from !== null) {
        await this.replace(each, from);
      }
    }
    await syncFolders(wanted.map((each) => dirname(each.file)));
    return { kind: "put-back", lost };
  }

  private placed({ place, files }: ProvenConversation): Placed[] {
    const main = files.filter(({ path }) => path === null);
    const beside = files.filter(({ path }) => path !== null);
    return [...main, ...beside].flatMap((proven) => {
      const file =
        proven.path === null
          ? place.file
          : (targetOf(place.beside, proven.path)?.file ?? null);
      return file === null ? [] : [{ proven, file }];
    });
  }

  private async mainHeld(placed: readonly Placed[]): Promise<MainHeld> {
    const main = placed.find(({ proven }) => proven.path === null) ?? null;
    if (main === null || !(await this.isHeld(main))) {
      return "other";
    }
    const size = (await regularFile(main.file))?.size ?? 0;
    return size > main.proven.bytes ? "went-on" : "as-sent";
  }

  private async isHeld(
    { proven, file }: Placed,
    mainHeld: MainHeld = "as-sent",
  ): Promise<boolean> {
    const { bytes, hash, sentHash, isDatabase, source } = proven;
    const found = await (isDatabase ? databaseSource : regularFile)(file);
    if (found === null) {
      return false;
    }
    if (found.size === source.size && found.mtimeMs === source.mtimeMs) {
      return true;
    }
    if (isDatabase) {
      const now = await this.contentOf(file, found);
      return (
        now?.hash === hash ||
        now?.hash === sentHash ||
        (mainHeld === "went-on" && now !== null && now.bytes >= bytes)
      );
    }
    if (found.size < bytes) {
      return false;
    }
    const start = await this.startOf(file, { ...found, bytes });
    return start === hash || start === sentHash;
  }

  private async startOf(
    file: string,
    { size, mtimeMs, bytes }: Omit<Hashed, "hash">,
  ): Promise<string> {
    const known = this.hashed.get(file) ?? null;
    if (
      known?.size === size &&
      known.mtimeMs === mtimeMs &&
      known.bytes === bytes
    ) {
      return known.hash;
    }
    const hash = await hashOfStart(file, bytes);
    this.hashed.set(file, { size, mtimeMs, bytes, hash });
    return hash;
  }

  private async contentOf(
    file: string,
    { size, mtimeMs }: Source,
  ): Promise<Hashed | null> {
    const known = this.hashed.get(file) ?? null;
    if (known?.size === size && known.mtimeMs === mtimeMs) {
      return known;
    }
    const snapshot = join(this.checks, `${randomUUID()}.sqlite`);
    try {
      await mkdir(this.checks, { recursive: true });
      const bytes = await snapshotTo(file, snapshot);
      const hash = await hashOfStart(snapshot, bytes);
      const content = { size, mtimeMs, bytes, hash };
      this.hashed.set(file, content);
      return content;
    } catch (error) {
      if (isUnreadable(error)) {
        return null;
      }
      throw error;
    } finally {
      await rm(snapshot, { force: true });
    }
  }

  private async isAsSent(
    file: string,
    { bytes, sentHash }: ProvenFile,
  ): Promise<boolean> {
    const found = await regularFile(file);
    return (
      found?.size === bytes && (await hashOfStart(file, bytes)) === sentHash
    );
  }

  private async replace(
    { proven: { isDatabase }, file }: Placed,
    from: string,
  ): Promise<void> {
    if (await exists(file)) {
      await rename(file, asideOf(file));
    }
    if (isDatabase) {
      await setCompanionsAside(file);
    }
    await copyNew(from, file);
  }
}
