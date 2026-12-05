import { appendFile, mkdir, open } from "node:fs/promises";
import { dirname } from "node:path";

import {
  lineOf,
  pageOf,
  readSizeOf,
} from "@repo/core/modules/friction/adapters/friction-log/friction-line.mapper";
import type {
  FrictionLogPage,
  FrictionLogPort,
} from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";

export interface FileFrictionLogOptions {
  path: string;
}

function isMissing(error: unknown): boolean {
  const code: unknown =
    error instanceof Error ? Reflect.get(error, "code") : null;
  return code === "ENOENT";
}

export class FileFrictionLogAdapter implements FrictionLogPort {
  private writes: Promise<void> = Promise.resolve();

  public constructor(private readonly options: FileFrictionLogOptions) {}

  public append(friction: Friction): Promise<void> {
    const written = this.writes.then(() => this.write(friction));
    this.writes = written.catch(() => undefined);
    return written;
  }

  private async write(friction: Friction): Promise<void> {
    await mkdir(dirname(this.options.path), { recursive: true });
    await appendFile(this.options.path, lineOf(friction), { mode: 0o600 });
  }

  public async readFrom(
    offset: number,
    limit: number,
  ): Promise<FrictionLogPage> {
    let file;
    try {
      file = await open(this.options.path, "r");
    } catch (error) {
      if (isMissing(error)) {
        return { entries: [], end: offset };
      }
      throw error;
    }
    try {
      const wanted = Buffer.alloc(readSizeOf(limit));
      const { bytesRead } = await file.read(wanted, 0, wanted.length, offset);
      return pageOf({ bytes: wanted.subarray(0, bytesRead), offset, limit });
    } finally {
      await file.close();
    }
  }
}
