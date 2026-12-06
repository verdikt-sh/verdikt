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
    const lines: SkillUseFileLine[] = [];
    let start = offset;
    let breakAt = this.#bytes.indexOf(LINE_BREAK, start);
    while (breakAt !== -1 && lines.length < maxLines) {
      lines.push({
        text: this.#bytes.subarray(start, breakAt).toString("utf8"),
        end: breakAt + 1,
      });
      start = breakAt + 1;
      breakAt = this.#bytes.indexOf(LINE_BREAK, start);
    }
    return Promise.resolve(lines);
  }

  public write(text: string): void {
    this.#bytes = Buffer.concat([this.#bytes, Buffer.from(text, "utf8")]);
  }

  public text(): string {
    return this.#bytes.toString("utf8");
  }
}
