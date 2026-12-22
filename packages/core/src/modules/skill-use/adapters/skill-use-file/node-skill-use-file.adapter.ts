import { mkdir, open } from "node:fs/promises";
import { dirname } from "node:path";

import { fileLinesFrom } from "@repo/core/libs/fs/file-lines";
import type {
  SkillUseFileLine,
  SkillUseFilePort,
} from "@repo/core/modules/skill-use/adapters/skill-use-file/skill-use-file.port";

const LINE_BREAK = 0x0a;

export class NodeSkillUseFileAdapter implements SkillUseFilePort {
  #tail: Promise<unknown> = Promise.resolve();

  public constructor(private readonly path: string) {}

  public append(line: string): Promise<void> {
    const next = this.#tail.catch(() => null).then(() => this.write(line));
    this.#tail = next;
    return next;
  }

  public readFrom(
    offset: number,
    maxLines: number,
  ): Promise<readonly SkillUseFileLine[]> {
    return fileLinesFrom(this.path, { offset, maxLines });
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
}
