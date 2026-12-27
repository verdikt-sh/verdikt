import { posix } from "node:path";

import { Injectable } from "@nestjs/common";
import { shebangOf } from "@repo/core/libs/text/shebang";
import type {
  ScriptExtension,
  ToolLanguage,
  ToolRunner,
} from "@repo/core/modules/tool/domain/tool/tool.types";

const RUNNERS: Readonly<
  Record<ScriptExtension, { language: ToolLanguage; runsWith: string }>
> = {
  ".sh": { language: "sh", runsWith: "bash" },
  ".py": { language: "py", runsWith: "python3" },
  ".js": { language: "js", runsWith: "node" },
  ".mjs": { language: "js", runsWith: "node" },
  ".ts": { language: "ts", runsWith: "node" },
  ".rb": { language: "rb", runsWith: "ruby" },
};

const INTERPRETERS: readonly { name: RegExp; language: ToolLanguage }[] = [
  { name: /^python[\d.]*$/u, language: "py" },
  { name: /^(?:node|nodejs)$/u, language: "js" },
  { name: /^(?:deno|bun|tsx|ts-node)$/u, language: "ts" },
  { name: /^(?:sh|bash|zsh|dash|ksh|fish)$/u, language: "sh" },
  { name: /^ruby[\d.]*$/u, language: "rb" },
];

export interface ToolCommand {
  program: string;
  command: string;
  args: string[];
}

const ENV = "env";
const ENV_ARGUMENT = /^-|=/u;

@Injectable()
export class ToolLanguageDomainService {
  public commentMarkOf(extension: ScriptExtension): "#" | "//" {
    const { runsWith } = RUNNERS[extension];
    return runsWith === "node" ? "//" : "#";
  }

  public languageOf({
    extension,
    content,
  }: {
    extension: ScriptExtension | null;
    content: string;
  }): ToolRunner {
    const byExtension = extension === null ? null : RUNNERS[extension];
    const runsWith = this.interpreterOf(content);
    if (runsWith === null) {
      return byExtension ?? RUNNERS[".sh"];
    }
    return {
      language:
        byExtension?.language ??
        INTERPRETERS.find(({ name }) => name.test(runsWith))?.language ??
        null,
      runsWith,
    };
  }

  public commandOf({
    extension,
    content,
    path,
  }: {
    extension: ScriptExtension | null;
    content: string;
    path: string;
  }): ToolCommand {
    const [command, ...args] = shebangOf(content);
    if (command === undefined) {
      const { runsWith } = RUNNERS[extension ?? ".sh"];
      return { program: runsWith, command: runsWith, args: [path] };
    }
    return {
      program: this.programOf(content) ?? command,
      command,
      args: [...args, path],
    };
  }

  private interpreterOf(content: string): string | null {
    const program = this.programOf(content);
    return program === null ? null : posix.basename(program);
  }

  private programOf(content: string): string | null {
    const [command, ...args] = shebangOf(content);
    if (command === undefined) {
      return null;
    }
    return posix.basename(command) === ENV
      ? (args.find((arg) => !ENV_ARGUMENT.test(arg)) ?? null)
      : command;
  }
}
