import {
  COMMAND_EXIT,
  type CommandExit,
} from "@repo/host/command/command-exit";

export interface RefusalInput {
  readonly message: string;
  readonly code: string;
  readonly help?: string | null;
  readonly exit?: CommandExit;
  readonly data?: unknown;
}

export class CommandRefusal extends Error {
  public readonly code: string;
  public readonly help: string | null;
  public readonly exit: CommandExit;
  public readonly data: unknown;

  public constructor({
    message,
    code,
    help = null,
    exit = COMMAND_EXIT.refused,
    data,
  }: RefusalInput) {
    super(message);
    this.name = "CommandRefusal";
    this.code = code;
    this.help = help;
    this.exit = exit;
    this.data = data;
  }
}

export function mistyped(message: string, help: string | null): CommandRefusal {
  return new CommandRefusal({
    message,
    help,
    code: "COMMAND.MISTYPED",
    exit: COMMAND_EXIT.mistyped,
  });
}

export function notFound(message: string, help: string | null): CommandRefusal {
  return new CommandRefusal({ message, help, code: "COMMAND.NOT_FOUND" });
}

export function closedRefusal(): CommandRefusal {
  return new CommandRefusal({
    code: "COMMAND.CLOSED",
    message:
      "Verdikt closed before this ended. Look in the app whether it was done.",
    exit: COMMAND_EXIT.notOpen,
  });
}

export function notBuilt(what: string): CommandRefusal {
  return new CommandRefusal({
    message: `${what} is not built yet.`,
    code: "COMMAND.NOT_BUILT",
  });
}
