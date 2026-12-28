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

export interface GrokPrintRequest {
  conversationId: string;
  prompt: string;
  env: Readonly<Record<string, string>>;
  timeoutMs: number;
  maxBytes: number;
  signal: AbortSignal | null;
}

export interface GrokConversationPlace {
  folder: string;
  addedFolders: readonly string[];
  sandbox: string | null;
}

export interface GrokServersFolder {
  root: string;
  name: string;
  config: string;
}

export interface GrokSkill {
  name: string;
  description: string | null;
  source: string;
  file: string | null;
}

export interface GrokConversationAsked {
  conversationId: string;
  env: Readonly<Record<string, string>>;
}

export interface GrokFolderAsked {
  folder: string;
  env: Readonly<Record<string, string>>;
}

export interface GrokPort {
  stamp(executable: string): Promise<string | null>;
  printedVersion(executable: string): Promise<string | null>;
  isSignedIn(executable: string): Promise<boolean | null>;
  listedModels(executable: string): Promise<readonly GrokListedModel[] | null>;
  isTrusted(
    executable: string,
    asked: GrokFolderAsked,
  ): Promise<boolean | null>;
  realFolder(folder: string): Promise<string>;
  keepServers(servers: GrokServersFolder): Promise<string>;
  conversationPlace(
    home: string,
    conversationId: string,
  ): Promise<GrokConversationPlace | null>;
  skipsInstructions(
    executable: string,
    asked: GrokFolderAsked,
  ): Promise<boolean>;
  printed(
    executable: string,
    request: GrokPrintRequest,
  ): Promise<string | null>;
  deleteConversation(
    executable: string,
    conversation: GrokConversationAsked,
  ): Promise<void>;
  listedSkills(
    executable: string,
    folder: string,
  ): Promise<readonly GrokSkill[] | null>;
  keepHooks(hooks: readonly GrokHook[]): Promise<string>;
  conversationLines(
    projectsFolder: string,
    conversationId: string,
  ): Promise<readonly string[] | null>;
}
