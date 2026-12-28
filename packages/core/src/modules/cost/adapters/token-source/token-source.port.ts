import type { TokenReading } from "@repo/core/modules/cost/domain/token-reading/token-reading.types";
import type {
  AgentName,
  SessionConversationPlace,
} from "@repo/core/modules/session/session.service";

export const TOKEN_SOURCES = Symbol("TOKEN_SOURCES");

export const TOKEN_SOURCE_LINES_AT_ONCE = 200;

export type UnlocatedSession = Pick<
  SessionConversationPlace,
  "sessionId" | "startedAt"
>;

export interface TokenSourcePort {
  conversationFilesOf(
    sessions: readonly UnlocatedSession[],
  ): Promise<ReadonlyMap<string, string>>;
  readings(
    conversationFile: string,
    cursor: string | null,
  ): AsyncIterable<TokenReading>;
}

export type TokenSources = Readonly<Record<AgentName, TokenSourcePort | null>>;
