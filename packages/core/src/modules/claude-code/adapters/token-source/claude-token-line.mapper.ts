import type { ReplyTokens } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  claudeCallSchema,
  claudeCompactedSchema,
  claudeDatedSchema,
  claudeLineSchema,
  type ClaudeReply,
  claudeReplySchema,
  claudeToolResultSchema,
  type ClaudeUsage,
  claudeUserSchema,
  claudeWebSearchSchema,
} from "@repo/core/modules/claude-code/adapters/token-source/claude-token-source.schema";

const TOLD_MARK = /"(?:assistant|compact_boundary|model_call)"/u;
const SYNTHETIC_MODEL = "<synthetic>";
const STANDARD_SPEED = "standard";
const SOME_SUBAGENT = "subagent";
const COMPACT_SOURCE = "compact";
const MODEL_CALLS = "model-calls";
const SEARCH_MADE = /^(?:Links: \[|No links found\.)/gmu;
const SEARCH_FAILED = /^Web search error: /mu;

type CallTokens = Omit<ReplyTokens, "model" | "subagent" | "subagentSince">;

export type ClaudeTokenLine =
  | {
      kind: "reply";
      reply: ReplyTokens;
      agentId: string | null;
      searchIds: string[];
    }
  | { kind: "unread"; at: string | null; agentVersion: string | null }
  | {
      kind: "compacted";
      from: string;
      to: string;
      agentId: string | null;
      agentVersion: string | null;
    }
  | {
      kind: "compaction-sent";
      id: string;
      model: string;
      agentId: string | null;
    }
  | { kind: "compaction-asked"; id: string; parentId: string }
  | {
      kind: "compaction-answered";
      parentId: string | null;
      agentVersion: string | null;
      call: CallTokens;
    }
  | {
      kind: "searched";
      id: string;
      at: string;
      agentVersion: string | null;
      searches: number | null;
    };

interface LinePlace {
  subagent: string | null;
  awaited: readonly string[];
}

function parsed(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function countsOf(
  usage: ClaudeUsage,
): Pick<
  ReplyTokens,
  "promptTokens" | "region" | "speed" | "tokens" | "webSearches"
> {
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const cacheWriteLong = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const cacheWriteShort = Math.max(
    usage.cache_creation?.ephemeral_5m_input_tokens ?? 0,
    (usage.cache_creation_input_tokens ?? 0) - cacheWriteLong,
  );
  return {
    tokens: {
      input: usage.input_tokens,
      cacheRead,
      cacheWriteShort,
      cacheWriteLong,
      output: usage.output_tokens,
    },
    promptTokens:
      usage.input_tokens + cacheRead + cacheWriteShort + cacheWriteLong,
    webSearches: usage.server_tool_use?.web_search_requests ?? 0,
    speed: usage.speed ?? STANDARD_SPEED,
    region: usage.inference_geo ?? null,
  };
}

function replyIn(
  { message, ...reply }: ClaudeReply,
  subagent: string | null,
): ClaudeTokenLine {
  const agentId =
    subagent ??
    (reply.isSidechain === true ? (reply.agentId ?? SOME_SUBAGENT) : null);
  return {
    kind: "reply",
    reply: {
      id: `claude:${message.id}`,
      at: new Date(reply.timestamp),
      model: message.model,
      ...countsOf(message.usage),
      subagent: reply.attributionAgent ?? agentId,
      subagentSince: null,
      skill: reply.attributionSkill ?? null,
    },
    agentId,
    searchIds: message.content.flatMap(
      (part) => claudeWebSearchSchema.safeParse(part).data?.id ?? [],
    ),
  };
}

function answerIn(
  line: unknown,
  subagent: string | null,
): ClaudeTokenLine | null {
  const answer = claudeLineSchema.safeParse(line);
  if (
    !answer.success ||
    answer.data.isApiErrorMessage === true ||
    answer.data.message?.model === SYNTHETIC_MODEL
  ) {
    return null;
  }
  const reply = claudeReplySchema.safeParse(line);
  const { timestamp = null, version = null } = answer.data;
  return reply.success
    ? replyIn(reply.data, subagent)
    : { kind: "unread", at: timestamp, agentVersion: version };
}

function compactedIn(
  line: unknown,
  subagent: string | null,
): ClaudeTokenLine | null {
  const compacted = claudeCompactedSchema.safeParse(line);
  if (!compacted.success) {
    return null;
  }
  const { timestamp, version = null, compactMetadata } = compacted.data;
  const tookMs = compactMetadata?.durationMs ?? 0;
  return {
    kind: "compacted",
    from: new Date(new Date(timestamp).getTime() - tookMs).toISOString(),
    to: timestamp,
    agentId: compacted.data.agentId ?? subagent,
    agentVersion: version,
  };
}

function callIn(line: unknown): ClaudeTokenLine | null {
  const call = claudeCallSchema.safeParse(line);
  if (!call.success) {
    return null;
  }
  const { timestamp, version = null, attachment, uuid } = call.data;
  const { source, sent = null, came = null } = attachment;
  if (source !== COMPACT_SOURCE) {
    return came === null
      ? null
      : { kind: "unread", at: timestamp, agentVersion: version };
  }
  if (came !== null) {
    return {
      kind: "compaction-answered",
      parentId: call.data.parentUuid ?? null,
      agentVersion: version,
      call: {
        id: `claude:${came.requestId}`,
        at: new Date(timestamp),
        ...countsOf(came.usage),
        skill: null,
      },
    };
  }
  const summedUp = sent?.from.runs.findLast(
    ({ agentId: caller }) => caller !== MODEL_CALLS,
  );
  return sent === null || summedUp === undefined || uuid === undefined
    ? null
    : {
        kind: "compaction-sent",
        id: uuid,
        model: sent.model,
        agentId: summedUp.agentId ?? null,
      };
}

function searchesIn(text: string): number | null {
  const made = text.match(SEARCH_MADE)?.length ?? 0;
  return made === 0 && !SEARCH_FAILED.test(text) ? null : made;
}

function awaitedIn(
  line: unknown,
  awaited: readonly string[],
): ClaudeTokenLine | null {
  const user = claudeUserSchema.safeParse(line);
  if (!user.success) {
    return null;
  }
  const { uuid, parentUuid, timestamp, version, message, toolUseResult } =
    user.data;
  if (
    uuid !== undefined &&
    typeof parentUuid === "string" &&
    awaited.includes(parentUuid)
  ) {
    return { kind: "compaction-asked", id: uuid, parentId: parentUuid };
  }
  const result = message.content
    .flatMap((part) => claudeToolResultSchema.safeParse(part).data ?? [])
    .find(({ tool_use_id }) => awaited.includes(tool_use_id));
  return result === undefined || timestamp === undefined
    ? null
    : {
        kind: "searched",
        id: result.tool_use_id,
        at: timestamp,
        agentVersion: version ?? null,
        searches:
          result.is_error === true
            ? 0
            : (toolUseResult?.searchCount ?? searchesIn(result.content)),
      };
}

export function claudeLineTimeOf(text: string): Date | null {
  const dated = claudeDatedSchema.safeParse(parsed(text));
  return dated.success ? new Date(dated.data.timestamp) : null;
}

export function claudeTokenLineOf(
  text: string,
  { subagent, awaited }: LinePlace,
): ClaudeTokenLine | null {
  const isAwaited = awaited.some((id) => text.includes(id));
  if (!isAwaited && !TOLD_MARK.test(text)) {
    return null;
  }
  const line = parsed(text);
  return (
    answerIn(line, subagent) ??
    compactedIn(line, subagent) ??
    callIn(line) ??
    (isAwaited ? awaitedIn(line, awaited) : null)
  );
}
