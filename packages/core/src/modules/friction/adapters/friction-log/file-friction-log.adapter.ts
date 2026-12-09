import { appendFile, mkdir, open, stat } from "node:fs/promises";
import { dirname } from "node:path";

import {
  FRICTION_LOG_MAX_BYTES,
  FrictionLineMapper,
} from "@repo/core/modules/friction/adapters/friction-log/friction-line.mapper";
import type {
  FrictionLogAppend,
  FrictionLogPage,
  FrictionLogPort,
} from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";

export interface FileFrictionLogOptions {
  path: string;
  maxBytes?: number;
}

export class FileFrictionLogAdapter implements FrictionLogPort {
  private readonly lines = new FrictionLineMapper();
  private readonly maxBytes: number;
  private writes: Promise<unknown> = Promise.resolve();

  public constructor(private readonly options: FileFrictionLogOptions) {
    this.maxBytes = options.maxBytes ?? FRICTION_LOG_MAX_BYTES;
  }

  public append(friction: Friction): Promise<FrictionLogAppend> {
    const written = this.writes.then(() => this.write(friction));
    this.writes = written.catch(() => undefined);
    return written;
  }

  private async write(friction: Friction): Promise<FrictionLogAppend> {
    const line = this.lines.lineOf(friction);
    if ((await this.sizeOf()) + Buffer.byteLength(line) > this.maxBytes) {
      return "full";
    }
    await mkdir(dirname(this.options.path), { recursive: true });
    await appendFile(this.options.path, line, { mode: 0o600 });
    return "kept";
  }

  private async sizeOf(): Promise<number> {
    try {
      return (await stat(this.options.path)).size;
    } catch (error) {
      if (this.isMissing(error)) {
        return 0;
      }
      throw error;
    }
  }

  public async readFrom(
    offset: number,
    limit: number,
  ): Promise<FrictionLogPage> {
    let file;
    try {
      file = await open(this.options.path, "r");
    } catch (error) {
      if (this.isMissing(error)) {
        return { entries: [], end: offset, newer: false };
      }
      throw error;
    }
    try {
      const wanted = Buffer.alloc(this.lines.readSizeOf(limit));
      const { bytesRead } = await file.read(wanted, 0, wanted.length, offset);
      return this.lines.pageOf({
        bytes: wanted.subarray(0, bytesRead),
        offset,
        limit,
      });
    } finally {
      await file.close();
    }
  }

  private isMissing(error: unknown): boolean {
    const code: unknown =
      error instanceof Error ? Reflect.get(error, "code") : null;
    return code === "ENOENT";
  }
}
