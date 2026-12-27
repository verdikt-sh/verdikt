import { join } from "node:path";

import type {
  ClaudeCodePort,
  PrintedVersionOptions,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import type {
  PrintAnswer,
  PrintRequest,
  ProbeAnswer,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";

export interface FakeClaudeCodeFile {
  path: string;
  executable: boolean;
  prints: string | null;
}

export const FAKE_CLAUDE_CODE: FakeClaudeCodeFile = {
  path: "/usr/bin/claude",
  executable: true,
  prints: "2.4.1 (Claude Code)",
};

export class FakeClaudeCodeAdapter implements ClaudeCodePort {
  public readonly label = "Claude";
  public readonly probed: string[] = [];
  public readonly asked: PrintRequest[] = [];
  private printAnswer: Promise<PrintAnswer> = Promise.resolve(null);
  private readonly answersInTurn: Promise<PrintAnswer>[] = [];
  private readonly files: FakeClaudeCodeFile[];
  private readonly replaced = new Map<string, number>();

  public constructor(
    files: readonly FakeClaudeCodeFile[] = [FAKE_CLAUDE_CODE],
    private readonly answer: ProbeAnswer = "unsupported",
  ) {
    this.files = [...files];
  }

  public locate(searchPath: string): Promise<string | null> {
    const found = searchPath
      .split(":")
      .filter((folder) => folder !== "")
      .map((folder) => this.fileAt(join(folder, "claude")))
      .find((file) => file?.executable === true);
    return Promise.resolve(found?.path ?? null);
  }

  public stamp(executable: string): Promise<string | null> {
    return Promise.resolve(
      this.fileAt(executable) === null
        ? null
        : `${executable}:${this.replaced.get(executable) ?? 0}`,
    );
  }

  public replace(file: FakeClaudeCodeFile): void {
    const index = this.files.findIndex((known) => known.path === file.path);
    this.files.splice(index === -1 ? this.files.length : index, 1, file);
    this.replaced.set(file.path, (this.replaced.get(file.path) ?? 0) + 1);
  }

  public printedVersion(
    executable: string,
    { signal }: PrintedVersionOptions,
  ): Promise<string | null> {
    if (signal.aborted) {
      return Promise.resolve(null);
    }
    return Promise.resolve(this.fileAt(executable)?.prints ?? null);
  }

  public listedModels(executable: string): Promise<ProbeAnswer> {
    this.probed.push(executable);
    return Promise.resolve(
      this.fileAt(executable)?.executable === true ? this.answer : null,
    );
  }

  public printed(
    executable: string,
    request: PrintRequest,
  ): Promise<PrintAnswer> {
    if (this.fileAt(executable)?.executable !== true) {
      return Promise.resolve(null);
    }
    this.asked.push(request);
    return this.answersInTurn.shift() ?? this.printAnswer;
  }

  public answerPrints(answer: PrintAnswer | Promise<PrintAnswer>): void {
    this.printAnswer = Promise.resolve(answer);
  }

  public answerPrintsInTurn(
    ...texts: readonly (string | null | Promise<string | null>)[]
  ): void {
    this.answersInTurn.push(
      ...texts.map(async (text): Promise<PrintAnswer> => {
        const answered = await text;
        return answered === null ? null : { kind: "answered", text: answered };
      }),
    );
  }

  private fileAt(path: string): FakeClaudeCodeFile | null {
    return this.files.find((file) => file.path === path) ?? null;
  }
}
