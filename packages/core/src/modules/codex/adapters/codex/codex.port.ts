import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
export const CODEX_PORT = Symbol("CODEX_PORT");

export class CodexMissingException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_MISSING;
}

export class CodexModelNotListedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_MODEL_NOT_LISTED;
}

export interface CodexFiles {
  schemaFile: string;
  messageFile: string;
}

export interface CodexPort {
  stamp(executable: string): Promise<string | null>;
  printedVersion(
    executable: string,
    options: { timeoutMs: number },
  ): Promise<string | null>;
  writeSchema(sessionId: string, schema: string): Promise<CodexFiles>;
  closingMessage(sessionId: string): Promise<string | null>;
  discard(sessionId: string): Promise<void>;
  discardLeftovers(): Promise<void>;
}
