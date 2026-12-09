import { mkdir, open } from "node:fs/promises";
import { dirname } from "node:path";

import { isMissing } from "@repo/core/libs/fs/fs-errors";
import type {
  SkillUseFileLine,
  SkillUseFilePort,
} from "@repo/core/modules/skill-use/adapters/skill-use-file/skill-use-file.port";

const LINE_BREAK = 0x0a;
const CHUNK_BYTES = 64 * 1024;

export class NodeSkillUseFileAdapter implements SkillUseFilePort {
  #tail: Promise<unknown> = Promise.resolve();

  public constructor(private readonly path: string) {}

  public append(line: string): Promise<void> {
    const next = this.#tail.catch(() => null).then(() => this.write(line));
    this.#tail = next;
    return next;
  }

  public async readFrom(
    offset: number,
    maxLines: number,
  ): Promise<readonly SkillUseFileLine[]> {
    const handle = await this.opened();
    if (handle === null) {
      return [];
    }
    try {
      const lines: SkillUseFileLine[] = [];
      let start = offset;
      let pending = Buffer.alloc(0);
      while (lines.length < maxLines) {
        const chunk = Buffer.alloc(CHUNK_BYTES);
        const { bytesRead } = await handle.read(
          chunk,
          0,
          CHUNK_BYTES,
          start + pending.length,
        );
        if (bytesRead === 0) {
          return lines;
        }
        pending = Buffer.concat([pending, chunk.subarray(0, bytesRead)]);
        let breakAt = pending.indexOf(LINE_BREAK);
        while (breakAt !== -1 && lines.length < maxLines) {
          lines.push({
            text: pending.subarray(0, breakAt).toString("utf8"),
            end: start + breakAt + 1,
          });
          start += breakAt + 1;
          pending = pending.subarray(breakAt + 1);
          breakAt = pending.indexOf(LINE_BREAK);
        }
      }
      return lines;
    } finally {
      await handle.close();
    }
  }

  private async write(line: string): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    const handle = await open(this.path, "a+");
    try {
      const { size } = await handle.stat();
      const last = Buffer.alloc(1);
      if (size > 0) {
        await handle.read(last, 0, 1, size - 1);
      }
      const prefix = size > 0 && last[0] !== LINE_BREAK ? "\n" : "";
      await handle.appendFile(`${prefix}${line}\n`, "utf8");
    } finally {
      await handle.close();
    }
  }

  private async opened() {
    try {
      return await open(this.path, "r");
    } catch (error) {
      if (isMissing(error)) {
        return null;
      }
      throw error;
    }
  }
}
