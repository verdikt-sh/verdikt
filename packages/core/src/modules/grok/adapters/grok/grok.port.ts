import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export const GROK_PORT = Symbol("GROK_PORT");

export class GrokMissingException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_MISSING;
}

export class GrokModelNotListedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.AGENT_MODEL_NOT_LISTED;
}

export interface GrokListedModel {
  id: string;
  name: string;
  description: string | null;
  efforts: readonly string[];
}

export interface GrokHook {
  event: string;
  command: string;
  timeoutSeconds: number;
}

export interface GrokSkill {
  name: string;
  description: string | null;
  source: string;
  file: string | null;
}

export interface GrokPort {
  stamp(executable: string): Promise<string | null>;
  printedVersion(executable: string): Promise<string | null>;
  isSignedIn(executable: string): Promise<boolean | null>;
  listedModels(executable: string): Promise<readonly GrokListedModel[] | null>;
  listedSkills(
    executable: string,
    folder: string,
  ): Promise<readonly GrokSkill[] | null>;
  keepHooks(hooks: readonly GrokHook[]): Promise<string>;
  conversationLines(
    home: string,
    conversationId: string,
  ): Promise<readonly string[] | null>;
}
