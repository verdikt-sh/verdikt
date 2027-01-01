import { createHash, randomUUID } from "node:crypto";
import {
  type FileHandle,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";

import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import { isMissing } from "@repo/core/libs/fs/fs-errors";
import {
  DOWNLOAD_LIMITS,
  type DownloadLimits,
  type DownloadUse,
  toPrune,
  unpacked,
} from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/downloaded-conversation.constants";
import type {
  Assembled,
  DownloadedChunk,
  DownloadedConversation,
  DownloadedConversationPort,
  DownloadOf,
  DownloadsPrune,
  WholeCopy,
  WholeSideFile,
} from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/downloaded-conversation.port";

const CONVERSATION = /^([\w-]+)\.jsonl$/u;
const CHUNK = /^(\d+)_([0-9a-f]{64})$/u;
const FILE_MODE = 0o600;
const FOLDER_MODE = 0o700;

export interface FileDownloadedConversationOptions {
  root: string;
  limits?: DownloadLimits;
}

interface HeldChunk {
  hash: string;
  path: string;
}

async function unlessMissing<Value>(
  work: Promise<Value>,
  missing: Value,
): Promise<Value> {
  try {
    return await work;
  } catch (error) {
    if (isMissing(error)) {
      return missing;
    }
    throw error;
  }
}

function namesIn(folder: string): Promise<string[]> {
  return unlessMissing(readdir(folder), []);
}

export class FileDownloadedConversationAdapter implements DownloadedConversationPort {
  private readonly limits: DownloadLimits;

  public constructor(
    private readonly options: FileDownloadedConversationOptions,
  ) {
    this.limits = options.limits ?? DOWNLOAD_LIMITS;
  }

  public async find(sessionId: string): Promise<DownloadedConversation | null> {
    const folder = this.folderOf(sessionId);
    for (const name of await namesIn(folder)) {
      const copyId = CONVERSATION.exec(name)?.[1] ?? null;
      const file = join(folder, name);
      const found =
        copyId === null ? null : await unlessMissing(stat(file), null);
      if (copyId !== null && found !== null) {
        return { copyId, bytes: found.size, file };
      }
    }
    return null;
  }

  public async sizes(): Promise<ReadonlyMap<string, number>> {
    const sizes = await inBatches(await namesIn(this.options.root), {
      size: FILE_READS_AT_ONCE,
      map: async (sessionId): Promise<[string, number]> => [
        sessionId,
        await this.bytesUnder(this.folderOf(sessionId)),
      ],
    });
    return new Map(sizes);
  }

  public async among(
    sessionIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const asked = new Set(sessionIds);
    const present = (await namesIn(this.options.root)).filter((name) =>
      asked.has(name),
    );
    const found = await inBatches(present, {
      size: FILE_READS_AT_ONCE,
      map: (sessionId) => this.find(sessionId),
    });
    return new Set(present.filter((_, index) => found[index] !== null));
  }

  public async heldChunks(of: DownloadOf): Promise<ReadonlySet<number>> {
    return new Set((await this.chunksOf(of)).keys());
  }

  public async addChunk(
    of: DownloadOf,
    { seq, hash, gzip }: DownloadedChunk,
  ): Promise<boolean> {
    if ((await unpacked({ gzip, hash })) === null) {
      return false;
    }
    const folder = this.chunksFolderOf(of);
    await mkdir(folder, { recursive: true, mode: FOLDER_MODE });
    const temporary = join(folder, `${randomUUID()}.tmp`);
    await writeFile(temporary, gzip, { mode: FILE_MODE });
    await rename(temporary, join(folder, `${String(seq)}_${hash}`));
    return true;
  }

  public async assemble(of: DownloadOf, whole: WholeCopy): Promise<Assembled> {
    const folder = this.folderOf(of.sessionId);
    const temporary = join(folder, `${randomUUID()}.tmp`);
    const name = `${of.copyId}.jsonl`;
    try {
      const handle = await open(temporary, "wx", FILE_MODE);
      try {
        const written = await this.write(handle, { of, whole });
        if (written !== "assembled") {
          return written;
        }
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temporary, join(folder, name));
    } finally {
      await rm(temporary, { force: true });
    }
    for (const other of await namesIn(folder)) {
      if (other !== name) {
        await rm(join(folder, other), { recursive: true, force: true });
      }
    }
    return "assembled";
  }

  public async addBeside(
    of: DownloadOf,
    { hash, bytes, chunks }: WholeSideFile,
  ): Promise<string | null> {
    const folder = join(this.folderOf(of.sessionId), `${of.copyId}.beside`);
    const file = join(folder, hash);
    if ((await unlessMissing(stat(file), null)) !== null) {
      return file;
    }
    await mkdir(folder, { recursive: true, mode: FOLDER_MODE });
    const temporary = join(folder, `${randomUUID()}.tmp`);
    try {
      const handle = await open(temporary, "wx", FILE_MODE);
      const digest = createHash("sha256");
      let written = 0;
      try {
        for await (const chunk of chunks) {
          const raw = await unpacked(chunk);
          if (raw === null) {
            return null;
          }
          await handle.appendFile(raw);
          digest.update(raw);
          written += raw.length;
        }
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (written !== bytes || digest.digest("hex") !== hash) {
        return null;
      }
      await rename(temporary, file);
      return file;
    } finally {
      await rm(temporary, { force: true });
    }
  }

  public discardChunks(of: DownloadOf): Promise<void> {
    return rm(this.chunksFolderOf(of), { recursive: true, force: true });
  }

  public remove(sessionId: string): Promise<void> {
    return rm(this.folderOf(sessionId), { recursive: true, force: true });
  }

  public async used(sessionId: string, at: Date): Promise<void> {
    await unlessMissing(utimes(this.folderOf(sessionId), at, at), undefined);
  }

  public async prune({ at, busy }: DownloadsPrune): Promise<void> {
    const uses: DownloadUse[] = [];
    for (const sessionId of await namesIn(this.options.root)) {
      const folder = this.folderOf(sessionId);
      const found = await unlessMissing(stat(folder), null);
      if (found !== null) {
        uses.push({
          sessionId,
          bytes: await this.bytesUnder(folder),
          usedAt: found.mtimeMs,
        });
      }
    }
    for (const sessionId of toPrune(uses, { at, busy, limits: this.limits })) {
      await rm(this.folderOf(sessionId), { recursive: true, force: true });
    }
  }

  private async write(
    handle: FileHandle,
    { of, whole }: { of: DownloadOf; whole: WholeCopy },
  ): Promise<Assembled> {
    const held = await this.chunksOf(of);
    let bytes = 0;
    for (let seq = 0; seq < whole.chunks; seq += 1) {
      const chunk = held.get(seq) ?? null;
      if (chunk === null) {
        return "chunk-missing";
      }
      const raw = await unpacked({
        gzip: await readFile(chunk.path),
        hash: chunk.hash,
      });
      if (raw === null) {
        await rm(chunk.path, { force: true });
        return "chunk-missing";
      }
      await handle.appendFile(raw);
      bytes += raw.length;
    }
    if (bytes !== whole.bytes) {
      await this.discardChunks(of);
      return "other-size";
    }
    return "assembled";
  }

  private async chunksOf(of: DownloadOf): Promise<Map<number, HeldChunk>> {
    const folder = this.chunksFolderOf(of);
    const held = new Map<number, HeldChunk>();
    for (const name of await namesIn(folder)) {
      const [, seq, hash] = CHUNK.exec(name) ?? [];
      if (seq !== undefined && hash !== undefined) {
        held.set(Number(seq), { hash, path: join(folder, name) });
      }
    }
    return held;
  }

  private async bytesUnder(folder: string): Promise<number> {
    const entries = await unlessMissing(
      readdir(folder, { recursive: true }),
      [],
    );
    let bytes = 0;
    for (const entry of entries) {
      const found = await unlessMissing(stat(join(folder, entry)), null);
      bytes += found?.isFile() === true ? found.size : 0;
    }
    return bytes;
  }

  private folderOf(sessionId: string): string {
    return join(this.options.root, sessionId);
  }

  private chunksFolderOf({ sessionId, copyId }: DownloadOf): string {
    return join(this.folderOf(sessionId), `${copyId}.chunks`);
  }
}
