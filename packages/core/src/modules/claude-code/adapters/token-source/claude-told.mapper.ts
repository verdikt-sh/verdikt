import type {
  ReplyTokens,
  UnreadReplies,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import type { ClaudeTokenLine } from "@repo/core/modules/claude-code/adapters/token-source/claude-token-line.mapper";
import type { ClaudeCursor } from "@repo/core/modules/claude-code/adapters/token-source/claude-token-source.schema";

export type ToldSoFar = Omit<ClaudeCursor, "offsets">;

type Compactions = ToldSoFar["compactions"];
type Compaction = Compactions["uncalled"][number];
type CompactionCall = Compactions["answered"][number];
type LineOf<Kind extends ClaudeTokenLine["kind"]> = Extract<
  ClaudeTokenLine,
  { kind: Kind }
>;

interface Told {
  told: ToldSoFar;
  replies: ReplyTokens[];
}

const NO_TOKENS = {
  input: 0,
  cacheRead: 0,
  cacheWriteShort: 0,
  cacheWriteLong: 0,
  output: 0,
};

function isCallOf(
  { from, to, agentId }: Compaction,
  call: CompactionCall,
): boolean {
  const at = new Date(call.at);
  return agentId === call.agentId && at >= new Date(from) && at <= new Date(to);
}

function without<Value>(
  record: Readonly<Record<string, Value>>,
  key: string | null,
): Record<string, Value> {
  return Object.fromEntries(
    Object.entries(record).filter(([each]) => each !== key),
  );
}

function latest(one: string | null, other: string | null): string | null {
  if (one === null || other === null) {
    return one ?? other;
  }
  return new Date(one) > new Date(other) ? one : other;
}

function unreadSince({ unread }: ToldSoFar, at: string | null): string | null {
  if (unread === null) {
    return at;
  }
  if (unread.from === null || at === null) {
    return unread.from;
  }
  return new Date(at) < new Date(unread.from) ? at : unread.from;
}

function withUnread(
  told: ToldSoFar,
  { at, agentVersion }: { at: string | null; agentVersion: string | null },
): ToldSoFar {
  const { unread } = told;
  return {
    ...told,
    unread: {
      from: unreadSince(told, at),
      to: latest(at, unread?.to ?? null),
      agentVersion: agentVersion ?? unread?.agentVersion ?? null,
    },
  };
}

function withCompactions(
  told: ToldSoFar,
  changed: Partial<Compactions>,
): ToldSoFar {
  return { ...told, compactions: { ...told.compactions, ...changed } };
}

function afterReply(
  { reply, agentId, searchIds }: LineOf<"reply">,
  told: ToldSoFar,
): Told {
  const { lastToldAt, subagents, searches } = told;
  const { model, speed, subagent, skill, at } = reply;
  const search = { model, speed, subagent, skill };
  return {
    replies: [reply],
    told: {
      ...told,
      lastToldAt: latest(at.toISOString(), lastToldAt),
      subagents:
        agentId === null || subagent === null || subagent === agentId
          ? subagents
          : { ...subagents, [agentId]: subagent },
      searches:
        searchIds.length === 0
          ? searches
          : {
              ...searches,
              ...Object.fromEntries(searchIds.map((id) => [id, search])),
            },
    },
  };
}

function afterSearch(
  { id, at, agentVersion, searches: made }: LineOf<"searched">,
  told: ToldSoFar,
): Told {
  const search = told.searches[id];
  const settled = { ...told, searches: without(told.searches, id) };
  if (made === null) {
    return { told: withUnread(settled, { at, agentVersion }), replies: [] };
  }
  return {
    told: settled,
    replies:
      search === undefined || made === 0
        ? []
        : [
            {
              ...search,
              subagentSince: null,
              id: `claude:${id}`,
              at: new Date(at),
              tokens: NO_TOKENS,
              promptTokens: 0,
              webSearches: made,
              region: null,
            },
          ],
  };
}

function afterCompacted(
  { kind: _kind, ...compaction }: LineOf<"compacted">,
  told: ToldSoFar,
): ToldSoFar {
  const { answered, uncalled } = told.compactions;
  const call = answered.find((each) => isCallOf(compaction, each));
  return call === undefined
    ? withCompactions(told, { uncalled: [...uncalled, compaction] })
    : withCompactions(told, {
        answered: answered.filter((each) => each !== call),
      });
}

function afterAsked(
  { id, parentId }: LineOf<"compaction-asked">,
  told: ToldSoFar,
): ToldSoFar {
  const { asked } = told.compactions;
  const call = asked[parentId];
  return call === undefined
    ? told
    : withCompactions(told, {
        asked: { ...without(asked, parentId), [id]: call },
      });
}

function afterAnswered(
  { parentId, agentVersion, call }: LineOf<"compaction-answered">,
  told: ToldSoFar,
): Told {
  const { asked, answered, uncalled } = told.compactions;
  const at = call.at.toISOString();
  const sent = asked[parentId ?? ""];
  if (sent === undefined) {
    return { told: withUnread(told, { at, agentVersion }), replies: [] };
  }
  const { model, agentId } = sent;
  const answer = { at, agentId };
  const compaction = uncalled.find((each) => isCallOf(each, answer));
  return {
    told: withCompactions(told, {
      asked: without(asked, parentId),
      answered: compaction === undefined ? [...answered, answer] : answered,
      uncalled: uncalled.filter((each) => each !== compaction),
    }),
    replies: [
      {
        ...call,
        model,
        subagent:
          agentId === null ? null : (told.subagents[agentId] ?? agentId),
        subagentSince: null,
      },
    ],
  };
}

export function awaitedBy({ searches, compactions }: ToldSoFar): string[] {
  return [...Object.keys(searches), ...Object.keys(compactions.asked)];
}

export function toldAfter(line: ClaudeTokenLine, told: ToldSoFar): Told {
  switch (line.kind) {
    case "reply":
      return afterReply(line, told);
    case "unread":
      return { told: withUnread(told, line), replies: [] };
    case "searched":
      return afterSearch(line, told);
    case "compacted":
      return { told: afterCompacted(line, told), replies: [] };
    case "compaction-sent": {
      const { id, model, agentId } = line;
      const asked = { ...told.compactions.asked, [id]: { model, agentId } };
      return { told: withCompactions(told, { asked }), replies: [] };
    }
    case "compaction-asked":
      return { told: afterAsked(line, told), replies: [] };
    case "compaction-answered":
      break;
  }
  return afterAnswered(line, told);
}

function timesOf(dates: readonly string[]): number[] {
  return dates.map((date) => new Date(date).getTime());
}

export function unreadOf({
  unread,
  compactions,
}: ToldSoFar): UnreadReplies | null {
  const spans = [...(unread === null ? [] : [unread]), ...compactions.uncalled];
  if (spans.length === 0) {
    return null;
  }
  const from = spans.map((span) => span.from).filter((date) => date !== null);
  const to = spans.map((span) => span.to).filter((date) => date !== null);
  return {
    from:
      from.length < spans.length ? null : new Date(Math.min(...timesOf(from))),
    to: to.length === 0 ? null : new Date(Math.max(...timesOf(to))),
    agentVersion:
      spans.findLast(({ agentVersion }) => agentVersion !== null)
        ?.agentVersion ?? null,
  };
}
