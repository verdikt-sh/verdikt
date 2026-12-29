import { Injectable } from "@nestjs/common";
import type { LogPiece } from "@repo/core/libs/process/output-log";
import { absoluteEntries } from "@repo/core/libs/process/shell-environment";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  ProcessService,
  type StartedProcess,
} from "@repo/core/modules/process/process.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import {
  ToolEndingDomainService,
  type ToolStartError,
} from "@repo/core/modules/tool/domain/services/tool-ending/tool-ending.domain-service";
import {
  type ToolCommand,
  ToolLanguageDomainService,
} from "@repo/core/modules/tool/domain/services/tool-language/tool-language.domain-service";
import { ToolNameDomainService } from "@repo/core/modules/tool/domain/services/tool-name/tool-name.domain-service";
import type { PlacedTool } from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import type { ToolStanding } from "@repo/core/modules/tool/services/tool-standing/tool-standing.service";

export interface RunToolProcessInput {
  callId: string;
  command: ToolCommand;
  cwd: string;
  env: Record<string, string>;
  timeoutMs: number | null;
  signal: AbortSignal;
  standing: () => Promise<ToolStanding>;
  onStarting: () => void;
  onStarted: () => Promise<void>;
  onOutput: (piece: LogPiece) => void;
}

export type ToolProcessOutcome =
  | { kind: "not-started"; error: ToolStartError }
  | { kind: "changed" }
  | {
      kind: "ended";
      code: number | null;
      signal: string | null;
      timedOut: boolean;
    };

const OWNER_KIND = "tool-call";
const NOT_FOUND = "ENOENT";
const LIBRARY_FOLDERS = ["PYTHONPATH", "NODE_PATH"];
const PYTHON_LEAVES_NO_CACHE = {
  PYTHONDONTWRITEBYTECODE: "1",
  PYTHONPYCACHEPREFIX: "/dev/null",
};

function fieldOf(error: unknown, name: "code" | "syscall"): string | null {
  const field: unknown =
    error instanceof Error ? Reflect.get(error, name) : null;
  return typeof field === "string" ? field : null;
}

@Injectable()
export class ToolProcessService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly processes: ProcessService,
    private readonly shell: ShellEnvironmentService,
    private readonly languages: ToolLanguageDomainService,
    private readonly names: ToolNameDomainService,
    private readonly endings: ToolEndingDomainService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "tool" });
  }

  public commandOf({ tool, path }: PlacedTool): ToolCommand {
    return this.languages.commandOf({
      extension: this.names.extensionOf(tool.path),
      content: tool.content,
      path,
    });
  }

  public async run({
    callId,
    command: { program, command, args },
    cwd,
    env,
    timeoutMs,
    signal,
    standing,
    onStarting,
    onStarted,
    onOutput,
  }: RunToolProcessInput): Promise<ToolProcessOutcome> {
    await this.shell.whenUsable();
    const located = program.includes("/")
      ? program
      : await this.shell.locate(program);
    if (located === null) {
      return {
        kind: "not-started",
        error: { command: program, code: NOT_FOUND },
      };
    }
    const last: { standing: ToolStanding } = { standing: "same" };
    let started: StartedProcess;
    try {
      started = await this.processes.start({
        owner: { kind: OWNER_KIND, id: callId },
        command: command === program ? located : command,
        args,
        cwd,
        env: {
          ...env,
          ...PYTHON_LEAVES_NO_CACHE,
          ...this.searchedFolders(env),
        },
        afterExit: "reap",
        ...(timeoutMs !== null && { timeoutMs }),
        input: "",
        signal,
        beforeSpawn: async () => {
          last.standing = await standing();
          if (last.standing === "changed") {
            throw new Error("the tool changed as it started");
          }
          onStarting();
        },
        onOutput,
      });
    } catch (error) {
      if (last.standing === "changed") {
        return { kind: "changed" };
      }
      const code = fieldOf(error, "code");
      this.logger.warn("a tool did not start", {
        callId,
        code,
        syscall: fieldOf(error, "syscall"),
        ...(code === null && {
          reason: this.endings.reasonOf({
            error,
            given: [...args, ...Object.values(env)],
          }),
        }),
      });
      return { kind: "not-started", error: { command: program, code } };
    }
    if (signal.aborted) {
      await this.processes.reap(started.id);
    }
    await onStarted();
    const exit = await started.exited;
    return {
      kind: "ended",
      code: exit.code,
      signal: exit.signal,
      timedOut: started.timedOut(),
    };
  }

  private searchedFolders(env: Record<string, string>): Record<string, string> {
    const shell = this.shell.agentEnvironment({});
    const libraries = LIBRARY_FOLDERS.flatMap((name) => {
      const folders = env[name] ?? shell[name];
      return folders === undefined
        ? []
        : [[name, absoluteEntries(folders)] as const];
    });
    return {
      ...Object.fromEntries(libraries),
      PATH: absoluteEntries(shell.PATH),
    };
  }

  public async stop(callId: string): Promise<boolean> {
    const reaped = await this.processes.reapOwner({
      kind: OWNER_KIND,
      id: callId,
    });
    return !reaped.includes("unconfirmed");
  }
}
