import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export const CODEX_PORT = Symbol("CODEX_PORT");

export class CodexMissingException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_MISSING;
}

export class CodexModelNotListedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_MODEL_NOT_LISTED;
}

export interface CodexTrustPlaces {
  folders: readonly string[];
  mainFolder: string;
}

export interface CodexPort {
  stamp(executable: string): Promise<string | null>;
  printedVersion(
    executable: string,
    options: { timeoutMs: number },
  ): Promise<string | null>;
  foldersTrustedAs(folder: string): Promise<CodexTrustPlaces>;
  ranWithNobodyThere(
    conversationId: string,
    sessionsFolders: readonly string[],
  ): Promise<boolean>;
  discardLeftovers(): Promise<void>;
}
