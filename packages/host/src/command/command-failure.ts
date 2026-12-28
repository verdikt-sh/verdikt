import { ORPCError } from "@orpc/server";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import {
  COMMAND_EXIT,
  type CommandExit,
} from "@repo/host/command/command-exit";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { printable } from "@repo/host/command/command-text";
import type { CommandErrorInput } from "@repo/host/command/command-voice";
import { isExceptionCode } from "@repo/sdk/exception-codes";

export interface CommandFailure extends CommandErrorInput {
  readonly exit: CommandExit;
  readonly expected: boolean;
}

function sentenceOf(message: string): string {
  const text = printable(message).trim();
  const whole = `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;
  return /[.!?:\n]$/u.test(whole) || whole.includes("\n") ? whole : `${whole}.`;
}

function originalOf(error: unknown): unknown {
  return error instanceof ORPCError && error.cause instanceof ExceptionBase
    ? error.cause
    : error;
}

export function isLeaving(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export function failureOf(error: unknown): CommandFailure {
  const original = originalOf(error);
  if (original instanceof CommandRefusal) {
    return {
      code: original.code,
      message: sentenceOf(original.message),
      help: original.help,
      exit: original.exit,
      expected: true,
      data: original.data,
    };
  }
  if (original instanceof ExceptionBase && isExceptionCode(original.code)) {
    return {
      code: original.code,
      message: sentenceOf(original.message),
      help: null,
      exit: COMMAND_EXIT.refused,
      expected: true,
    };
  }
  return {
    code: "COMMAND.FAILED",
    message: "Verdikt could not do it. Its log says why.",
    help: "verdikt report create",
    exit: COMMAND_EXIT.refused,
    expected: false,
  };
}
