import { AttachTerminalCommand } from "@repo/core/modules/terminal/commands/attach-terminal/attach-terminal.command";
import { CloseTerminalCommand } from "@repo/core/modules/terminal/commands/close-terminal/close-terminal.command";
import { OpenTerminalCommand } from "@repo/core/modules/terminal/commands/open-terminal/open-terminal.command";
import { ResizeTerminalCommand } from "@repo/core/modules/terminal/commands/resize-terminal/resize-terminal.command";
import { ListForegroundCommandsQuery } from "@repo/core/modules/terminal/queries/list-foreground-commands/list-foreground-commands.query";
import type {
  AttachTerminalInput,
  CloseTerminalInput,
  ForegroundCommands,
  ForegroundCommandsInput,
  OpenTerminalInput,
  ResizeTerminalInput,
  TerminalDone,
} from "@repo/sdk";

export function toOpenTerminalCommand(
  input: OpenTerminalInput,
): OpenTerminalCommand {
  return new OpenTerminalCommand({
    terminalId: input.terminalId,
    program: input.program,
    cwd: input.cwd,
    taskId: input.taskId,
    sessionId: input.sessionId,
    cols: input.cols,
    rows: input.rows,
  });
}

export function toResizeTerminalCommand(
  input: ResizeTerminalInput,
): ResizeTerminalCommand {
  return new ResizeTerminalCommand({
    terminalId: input.terminalId,
    cols: input.cols,
    rows: input.rows,
  });
}

export function toAttachTerminalCommand(
  input: AttachTerminalInput,
): AttachTerminalCommand {
  return new AttachTerminalCommand({ terminalId: input.terminalId });
}

export function toCloseTerminalCommand(
  input: CloseTerminalInput,
): CloseTerminalCommand {
  return new CloseTerminalCommand({ terminalId: input.terminalId });
}

export function toListForegroundCommandsQuery(
  input: ForegroundCommandsInput,
): ListForegroundCommandsQuery {
  return new ListForegroundCommandsQuery({ taskId: input.taskId });
}

export function toForegroundCommands(
  commands: readonly string[],
): ForegroundCommands {
  return { commands: [...commands] };
}

export function toTerminalDone(_done: void): TerminalDone {
  return null;
}
