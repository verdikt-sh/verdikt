export interface TokenCounts {
  input: number;
  cacheRead: number;
  cacheWriteShort: number;
  cacheWriteLong: number;
  output: number;
}

export interface ReplyTokens {
  id: string;
  at: Date;
  model: string;
  tokens: TokenCounts;
  promptTokens: number;
  webSearches: number;
  speed: string;
  region: string | null;
  subagent: string | null;
  subagentSince: Date | null;
  skill: string | null;
}

export interface UnreadReplies {
  from: Date | null;
  to: Date | null;
  agentVersion: string | null;
}

export type MissingConversation = "file-gone" | "history-off";

export interface TokenReading {
  replies: readonly ReplyTokens[];
  unread: UnreadReplies | null;
  missing: MissingConversation | null;
  lastToldAt: Date | null;
  cursor: string | null;
  more: boolean;
}

export interface ModelPrice {
  model: string;
  speed: string;
  from: string;
  perMillion: TokenCounts;
  above: { promptTokens: number; perMillion: TokenCounts | null } | null;
}

export interface AgentPrices {
  models: readonly ModelPrice[];
  webSearchUsd: number;
  regionFactors: Readonly<Record<string, number>>;
  pricedModelOf: (model: string) => string;
}
