import type {
  ReplyTokens,
  UnreadReplies,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  type GrokCounts,
  type GrokTurn,
  grokTurnEndSchema,
  grokTurnSchema,
  grokUsageSchema,
} from "@repo/core/modules/grok/adapters/token-source/grok-token-source.schema";

const SUBAGENT_TURN = /^usage:(?<subagent>[^:]+):/u;

const UNFINISHED_TURN = "unfinished:";

export interface GrokUsage {
  turns: readonly (GrokTurn | null)[];
  unread: UnreadReplies | null;
  lastToldAt: Date | null;
}

const UNKNOWN_FORMAT: GrokUsage = {
  turns: [],
  unread: { from: null, to: null, agentVersion: null },
  lastToldAt: null,
};

function endOf(turn: unknown): Date | null {
  const read = grokTurnEndSchema.safeParse(turn);
  return read.success ? new Date(read.data.endedAt) : null;
}

function unreadOf(turns: readonly unknown[]): UnreadReplies | null {
  if (turns.length === 0) {
    return null;
  }
  const ends = turns.map(endOf);
  const times = ends.flatMap((end) => (end === null ? [] : [end.getTime()]));
  return times.length < ends.length
    ? UNKNOWN_FORMAT.unread
    : {
        from: new Date(Math.min(...times)),
        to: new Date(Math.max(...times)),
        agentVersion: null,
      };
}

function lastEndOf(turns: readonly (GrokTurn | null)[]): Date | null {
  const ends = turns.flatMap((turn) =>
    turn === null || turn.turnId.startsWith(UNFINISHED_TURN)
      ? []
      : [Date.parse(turn.endedAt)],
  );
  return ends.length === 0 ? null : new Date(Math.max(...ends));
}

export function usageIn(text: string): GrokUsage {
  const read = grokUsageSchema.safeParse(JSON.parse(text));
  if (!read.success) {
    return UNKNOWN_FORMAT;
  }
  const { turns: told } = read.data;
  const turns = told.map((turn) => grokTurnSchema.safeParse(turn).data ?? null);
  return {
    turns,
    unread: unreadOf(told.filter((_turn, index) => turns[index] === null)),
    lastToldAt: lastEndOf(turns),
  };
}

function replyOf(
  { turnId, endedAt }: GrokTurn,
  {
    model,
    counts,
    isPrimary,
  }: { model: string; counts: GrokCounts; isPrimary: boolean },
): ReplyTokens {
  const { inputTokens, cachedReadTokens, cacheCreationTokens } = counts;
  return {
    id: isPrimary ? `grok:${turnId}` : `grok:${turnId}:${model}`,
    at: new Date(endedAt),
    model,
    tokens: {
      input: Math.max(0, inputTokens - cachedReadTokens - cacheCreationTokens),
      cacheRead: cachedReadTokens,
      cacheWriteShort: cacheCreationTokens,
      cacheWriteLong: 0,
      output: counts.outputTokens,
    },
    promptTokens: Math.round(inputTokens / counts.modelCalls),
    webSearches: 0,
    speed: "standard",
    region: null,
    subagent: SUBAGENT_TURN.exec(turnId)?.groups?.subagent ?? null,
    subagentSince: null,
    skill: null,
  };
}

export function repliesOf(turn: GrokTurn | null): ReplyTokens[] {
  if (turn === null) {
    return [];
  }
  const used = Object.entries(turn.modelUsage).filter(
    ([, counts]) => counts.modelCalls > 0,
  );
  const primary = turn.primaryModelId ?? used[0]?.[0] ?? null;
  return used.map(([model, counts]) =>
    replyOf(turn, { model, counts, isPrimary: model === primary }),
  );
}
