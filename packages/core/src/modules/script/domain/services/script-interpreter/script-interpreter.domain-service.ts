import { Injectable } from "@nestjs/common";
import type { ScriptName } from "@repo/core/modules/script/domain/script-run/script-run.types";

export interface ScriptInterpreter {
  command: string;
  args: string[];
}

const SHEBANG = "#!";
const DEFAULT_SHELL = "/bin/sh";

@Injectable()
export class ScriptInterpreterDomainService {
  public pathOf(script: ScriptName): string {
    return `.verdikt/${script}.sh`;
  }

  public interpreterOf({
    content,
    path,
  }: {
    content: string;
    path: string;
  }): ScriptInterpreter {
    const [interpreter, ...args] = this.shebangOf(content);
    return interpreter === undefined
      ? { command: DEFAULT_SHELL, args: [path] }
      : { command: interpreter, args: [...args, path] };
  }

  private shebangOf(content: string): string[] {
    const firstLine = content.split("\n", 1)[0] ?? "";
    if (!firstLine.startsWith(SHEBANG)) {
      return [];
    }
    return firstLine
      .slice(SHEBANG.length)
      .split(/[ \t\r]+/u)
      .filter((word) => word !== "");
  }
}
