import type { RunCommand } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";

export const COMMAND_MAILBOX_PORT = Symbol("COMMAND_MAILBOX_PORT");

export interface CommandMailbox {
  requestsFolder: string;
  answersFolder: string;
}

export interface CommandMailboxPort {
  open(sessionId: string, run: RunCommand): Promise<CommandMailbox>;
  close(sessionId: string): Promise<void>;
  discardLeftovers(): Promise<void>;
}
