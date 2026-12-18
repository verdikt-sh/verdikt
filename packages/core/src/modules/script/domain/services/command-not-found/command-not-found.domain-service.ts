import { Injectable } from "@nestjs/common";
import type { ScriptLogLine } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";

const COMMAND_NOT_FOUND = 127;

const MISSING_COMMAND_FORMATS = [
  /: ([^\s:]+): (?:command )?not found$/u,
  /command not found: (\S+)$/u,
  /^env: ['‘]?([^'’\s:]+)['’]?: No such file or directory$/u,
];

export interface ScriptExitInput {
  exitCode: number | null;
  path: string | null;
}

export interface MissingCommandInput {
  exitCode: number | null;
  lines: readonly ScriptLogLine[];
}

function commandNamedIn(text: string): string | null {
  for (const format of MISSING_COMMAND_FORMATS) {
    const name = format.exec(text)?.[1] ?? null;
    if (name !== null) {
      return name;
    }
  }
  return null;
}

@Injectable()
export class CommandNotFoundDomainService {
  public pathToShow({ exitCode, path }: ScriptExitInput): string | null {
    return exitCode === COMMAND_NOT_FOUND ? path : null;
  }

  public missingCommand({
    exitCode,
    lines,
  }: MissingCommandInput): string | null {
    if (exitCode !== COMMAND_NOT_FOUND) {
      return null;
    }
    for (const line of lines.toReversed()) {
      const name = line.stream === "err" ? commandNamedIn(line.text) : null;
      if (name !== null) {
        return name;
      }
    }
    return null;
  }
}
