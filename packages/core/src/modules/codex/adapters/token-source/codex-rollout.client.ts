import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream";
import { createZstdDecompress } from "node:zlib";

import { bufferLinesFrom, type FileLine } from "@repo/core/libs/fs/file-lines";
import { isNotThere } from "@repo/core/libs/fs/fs-errors";
import { codexMetaSchema } from "@repo/core/modules/codex/adapters/token-source/codex-token-source.schema";
import { z } from "zod";

const ROLLOUT_FILE = /^(?<plain>rollout-.+\.jsonl)(?:\.zst)?$/u;
const COMPRESSED_ENDING = ".zst";
const DAY_FOLDER = /(?<day>\d{4}\/\d{2}\/\d{2})$/u;
const DAY_CHARS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const LINE_BREAK = 0x0a;
const LEVELS_TO_SESSIONS = 4;

const bufferSchema = z.instanceof(Buffer);

export type RolloutMeta = z.infer<typeof codexMetaSchema>["payload"];

export interface StoredRollout {
  path: string;
  size: number | null;
  changedAt: Date;
}

export function parsedLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

async function statOf(path: string) {
  try {
    return await stat(path);
  } catch (error) {
    if (isNotThere(error)) {
      return null;
    }
    throw error;
  }
}

async function* bytesFrom(
  path: string,
  offset: number,
): AsyncGenerator<Buffer> {
  if (!path.endsWith(COMPRESSED_ENDING)) {
    for await (const chunk of createReadStream(path, { start: offset })) {
      yield bufferSchema.parse(chunk);
    }
    return;
  }
  const decompressed = createZstdDecompress();
  pipeline(createReadStream(path), decompressed, () => undefined);
  let toSkip = offset;
  for await (const chunk of decompressed) {
    const bytes = bufferSchema.parse(chunk);
    const skipped = Math.min(toSkip, bytes.length);
    toSkip -= skipped;
    yield bytes.subarray(skipped);
  }
}

export class CodexRolloutClient {
  public sessionsFolderOf(rollout: string): string {
    return Array.from({ length: LEVELS_TO_SESSIONS }).reduce<string>(
      (folder) => dirname(folder),
      rollout,
    );
  }

  public dayOf(rollout: string): Date | null {
    const day = DAY_FOLDER.exec(dirname(rollout))?.groups?.day ?? null;
    return day === null ? null : new Date(day.replaceAll("/", "-"));
  }

  public async stored(rollout: string): Promise<StoredRollout | null> {
    const plain = await statOf(rollout);
    if (plain !== null) {
      return { path: rollout, size: plain.size, changedAt: plain.mtime };
    }
    const path = `${rollout}${COMPRESSED_ENDING}`;
    const compressed = await statOf(path);
    return compressed === null
      ? null
      : { path, size: null, changedAt: compressed.mtime };
  }

  public async between(
    sessionsFolder: string,
    { from, to }: { from: Date; to: Date },
  ): Promise<string[]> {
    const days = new Set<string>();
    for (let at = from.getTime(); at <= to.getTime(); at += DAY_MS) {
      days.add(new Date(at).toISOString().slice(0, DAY_CHARS));
    }
    const rollouts = new Set<string>();
    for (const day of days) {
      const folder = join(sessionsFolder, ...day.split("-"));
      for (const name of await this.namesIn(folder)) {
        const plain = ROLLOUT_FILE.exec(name)?.groups?.plain ?? null;
        if (plain !== null) {
          rollouts.add(join(folder, plain));
        }
      }
    }
    return [...rollouts].toSorted();
  }

  public async *linesOf(
    { path }: StoredRollout,
    offset: number,
  ): AsyncGenerator<FileLine> {
    let start = offset;
    let waiting: Buffer[] = [];
    for await (const chunk of bytesFrom(path, offset)) {
      waiting.push(chunk);
      if (chunk.includes(LINE_BREAK)) {
        const bytes = Buffer.concat(waiting);
        const lines = bufferLinesFrom(bytes, { offset: 0, maxLines: Infinity });
        for (const { text, end } of lines) {
          yield { text, end: start + end };
        }
        const used = lines.at(-1)?.end ?? 0;
        start += used;
        waiting = [bytes.subarray(used)];
      }
    }
  }

  public async metaOf(rollout: StoredRollout): Promise<RolloutMeta | null> {
    for await (const { text } of this.linesOf(rollout, 0)) {
      return this.metaIn(text);
    }
    return null;
  }

  public metaIn(line: string): RolloutMeta | null {
    const meta = codexMetaSchema.safeParse(parsedLine(line));
    return meta.success ? meta.data.payload : null;
  }

  private async namesIn(folder: string): Promise<string[]> {
    try {
      return await readdir(folder);
    } catch (error) {
      if (isNotThere(error)) {
        return [];
      }
      throw error;
    }
  }
}
