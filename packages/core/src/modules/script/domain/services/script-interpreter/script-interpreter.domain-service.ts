import { Injectable } from "@nestjs/common";
import { shebangOf } from "@repo/core/libs/text/shebang";
import type { ScriptName } from "@repo/core/modules/script/domain/script-run/script-run.types";

export interface ScriptInterpreter {
  command: string;
  args: string[];
}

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
    const [interpreter, ...args] = shebangOf(content);
    return interpreter === undefined
      ? { command: DEFAULT_SHELL, args: [path] }
      : { command: interpreter, args: [...args, path] };
  }
}
