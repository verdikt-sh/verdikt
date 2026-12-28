import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export const CODEX_PORT = Symbol("CODEX_PORT");

export class CodexMissingException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.CODEX_MISSING;
}

export interface CodexFiles {
  schemaFile: string;
  messageFile: string;
}

export interface CodexPort {
  readonly label: string;
  writeSchema(sessionId: string, schema: string): Promise<CodexFiles>;
  closingMessage(sessionId: string): Promise<string | null>;
  discard(sessionId: string): Promise<void>;
  discardLeftovers(): Promise<void>;
}
