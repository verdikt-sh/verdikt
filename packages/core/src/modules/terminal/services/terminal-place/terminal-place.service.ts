import { homedir } from "node:os";

import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { StartPtyInput } from "@repo/core/modules/pty/pty.service";
import {
  ScriptService,
  type ShellPlaceInput,
} from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import type { OpenTerminalProps } from "@repo/core/modules/terminal/commands/open-terminal/open-terminal.command";
import type { TerminalProgram } from "@repo/core/modules/terminal/terminal.config";

export interface TerminalPlace extends Pick<
  StartPtyInput,
  | "owner"
  | "command"
  | "args"
  | "cwd"
  | "env"
  | "onStatusReport"
  | "onLastScreen"
> {
  taskId: string | null;
}

export interface PlacedTerminal extends Omit<
  OpenTerminalProps,
  "cols" | "rows"
> {
  signal: AbortSignal;
  runId: string | null;
}

export interface PlaceRefusal {
  expected: boolean;
  error: unknown;
}

const PLACE_REFUSALS: ReadonlySet<string> = new Set([
  EXCEPTION_CODES.TASK_OFF,
  EXCEPTION_CODES.SCRIPT_LAUNCH_NOT_PASSED,
]);

const ANNOUNCE_THEN_RUN = `printf '%s\\n\\n' "$0"; exec "$@"`;

const PROGRAM_ARGS: Readonly<Record<TerminalProgram, readonly string[]>> = {
  agent: [],
  shell: ["-l"],
};

@Injectable()
export class TerminalPlaceService {
  public constructor(
    private readonly scripts: ScriptService,
    private readonly sessions: SessionService,
    private readonly tasks: TaskService,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly flows: FlowService,
    private readonly agents: AgentProviderService,
  ) {}

  public async startIn<T>(
    { signal, runId, ...input }: PlacedTerminal,
    start: (place: TerminalPlace) => Promise<T>,
  ): Promise<T> {
    const { program, sessionId } = input;
    if (sessionId === null) {
      return start(await this.placeOf(input));
    }
    if (program !== "agent") {
      throw new ArgumentInvalidException("a session runs only its agent");
    }
    const request = {
      sessionId,
      folders: this.tasks,
      signal,
      runId,
      folderOf: async (placed: ShellPlaceInput) =>
        (await this.scripts.shellPlace(placed)).cwd,
    };
    return this.sessions.start(request, async (session) => {
      const { cwd, env } = await this.scripts.shellPlace({
        taskId: session.taskId,
        laneId: session.laneId,
      });
      await session.requireIn(cwd);
      const step = await this.flows.stepPlayedBy(sessionId);
      if (step !== null) {
        await this.flows.codeKept(step);
      }
      return start({
        owner: { kind: "session", id: sessionId },
        ...this.announced(session, await session.noticeIn(cwd)),
        cwd,
        env: { ...env, ...session.env },
        onStatusReport: (report) => {
          this.sessions.reported(sessionId, report);
        },
        onLastScreen: (screen) => {
          void this.sessions.keepScreen(sessionId, screen);
        },
        taskId: session.taskId,
      });
    });
  }

  public async refusalOf(taskId: string): Promise<PlaceRefusal | null> {
    try {
      await this.scripts.shellPlace({ taskId, laneId: null });
      return null;
    } catch (error) {
      return {
        expected:
          error instanceof ExceptionBase && PLACE_REFUSALS.has(error.code),
        error,
      };
    }
  }

  private announced(
    { command, args }: Pick<TerminalPlace, "command" | "args">,
    notice: string | null,
  ): Pick<TerminalPlace, "command" | "args"> {
    return notice === null
      ? { command, args }
      : {
          command: "/bin/sh",
          args: ["-c", ANNOUNCE_THEN_RUN, notice, command, ...args],
        };
  }

  private async placeOf(
    input: Omit<PlacedTerminal, "signal" | "runId">,
  ): Promise<TerminalPlace> {
    const { program, taskId } = input;
    const args = [...PROGRAM_ARGS[program]];
    if (taskId === null) {
      if (program === "shell") {
        throw new ArgumentInvalidException(
          "a shell opens only in the worktree of a task",
        );
      }
      return {
        owner: { kind: "terminal", id: input.terminalId },
        command: await this.commandOf(program),
        args,
        cwd: input.cwd ?? homedir(),
        taskId: null,
      };
    }
    const { cwd, env } = await this.scripts.shellPlace({
      taskId,
      laneId: null,
    });
    return {
      owner: { kind: "worktree", id: taskId },
      command: await this.commandOf(program),
      args,
      cwd,
      env,
      taskId,
    };
  }

  private async commandOf(program: TerminalProgram): Promise<string> {
    return program === "shell"
      ? this.shellEnvironment.loginShell()
      : this.agents.get(await this.agents.defaultAgent()).description.command;
  }
}
