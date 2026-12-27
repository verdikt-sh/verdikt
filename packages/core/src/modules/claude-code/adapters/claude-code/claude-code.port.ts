import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import type {
  PrintAnswer,
  PrintRequest,
  ProbeAnswer,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";

export type { PrintAnswer, PrintRequest };

export const CLAUDE_CODE_PORT = Symbol("CLAUDE_CODE_PORT");

export class ClaudeCodeMissingException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.CLAUDE_CODE_MISSING;
}

export class ClaudeModelNotListedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.CLAUDE_CODE_MODEL_NOT_LISTED;
}

export interface PrintedVersionOptions {
  signal: AbortSignal;
  timeoutMs: number;
}

export interface ListedModelsOptions {
  timeoutMs: number;
}

export interface ClaudeCodePort {
  readonly label: string;
  locate(searchPath: string): Promise<string | null>;
  stamp(executable: string): Promise<string | null>;
  printedVersion(
    executable: string,
    options: PrintedVersionOptions,
  ): Promise<string | null>;
  listedModels(
    executable: string,
    options: ListedModelsOptions,
  ): Promise<ProbeAnswer>;
  printed(executable: string, request: PrintRequest): Promise<PrintAnswer>;
}
