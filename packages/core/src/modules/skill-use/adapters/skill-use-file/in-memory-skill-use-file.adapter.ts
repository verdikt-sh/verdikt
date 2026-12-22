import { bufferLinesFrom } from "@repo/core/libs/fs/file-lines";
import type {
  SkillUseFileLine,
  SkillUseFilePort,
} from "@repo/core/modules/skill-use/adapters/skill-use-file/skill-use-file.port";

const LINE_BREAK = 0x0a;

export class InMemorySkillUseFileAdapter implements SkillUseFilePort {
  #bytes = Buffer.alloc(0);

  public append(line: string): Promise<void> {
    const last = this.#bytes.at(-1);
    const prefix = last !== undefined && last !== LINE_BREAK ? "\n" : "";
    this.write(`${prefix}${line}\n`);
    return Promise.resolve();
  }

  public readFrom(
    offset: number,
    maxLines: number,
  ): Promise<readonly SkillUseFileLine[]> {
    return Promise.resolve(bufferLinesFrom(this.#bytes, { offset, maxLines }));
  }

  public write(text: string): void {
    this.#bytes = Buffer.concat([this.#bytes, Buffer.from(text, "utf8")]);
  }

  public text(): string {
    return this.#bytes.toString("utf8");
  }
}
