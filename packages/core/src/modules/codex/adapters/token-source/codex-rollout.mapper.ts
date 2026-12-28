import type { ReplyTokens } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  parsedLine,
  type RolloutMeta,
  type StoredRollout,
} from "@repo/core/modules/codex/adapters/token-source/codex-rollout.client";
import {
  codexAnswerSchema,
  codexGuardianMarkSchema,
  codexGuardianSchema,
  codexInstructionSchema,
  type CodexLine,
  codexLineSchema,
  codexOwnerSchema,
  codexRecordSchema,
  codexReviewEndSchema,
  type CodexRolloutState,
  codexSettingsSchema,
  codexTokenCountSchema,
  codexToolOutputSchema,
  codexTurnEndSchema,
  codexTurnSchema,
  type CodexUntold,
  type CodexUsage,
} from "@repo/core/modules/codex/adapters/token-source/codex-token-source.schema";
import { tierMarkedIn } from "@repo/core/modules/codex/domain/codex-speed/codex-speed.catalog";

export const RECORD_MARK = '"token_usage_record"';
const LINE_MARKS = [
  RECORD_MARK,
  '"response_item"',
  '"turn_context"',
  '"thread_settings_applied"',
  '"raw_response_completed"',
  '"token_count"',
  '"task_complete"',
  '"turn_complete"',
  '"turn_aborted"',
  '"exited_review_mode"',
  '"ExitedReviewMode"',
] as const;
const SEARCH_ACTION = "search";
const GUARDIAN = "guardian";
const UNKNOWN_SPEED = "unknown";
const STANDARD_SPEED = "standard";
const FAST_SPEED = "fast";
const SPEED_OF_TIER: Readonly<Record<string, string>> = {
  auto: STANDARD_SPEED,
  default: STANDARD_SPEED,
  priority: FAST_SPEED,
};

export interface ConversationRollout {
  stored: StoredRollout;
  name: string;
  meta: RolloutMeta | null;
  subagent: string | null;
}

interface CodexReply {
  id: string;
  at: string;
  model: string;
  usage: CodexUsage;
  speed: string;
  subagent: string | null;
  webSearches: number;
}

export interface Portion {
  replies: ReplyTokens[];
  unread: CodexUntold | null;
  lastToldAt: string | null;
  linesLeft: number;
}

interface RolloutPlace {
  rollout: ConversationRollout;
  state: CodexRolloutState;
  portion: Portion;
}

function earlierOf(one: string | null, other: string | null): string | null {
  return one === null || other === null || one < other ? one : other;
}

function laterOf(one: string | null, other: string | null): string | null {
  return one === null || other === null || one > other ? one : other;
}

export function widened(
  known: CodexUntold | null,
  more: CodexUntold,
): CodexUntold {
  return known === null
    ? more
    : {
        from: more.from === null ? null : earlierOf(known.from, more.from),
        to: more.to === null ? null : laterOf(known.to, more.to),
        agentVersion: more.agentVersion ?? known.agentVersion,
      };
}

function speedOf(tier: string | null): string {
  return tier === null ? STANDARD_SPEED : (SPEED_OF_TIER[tier] ?? tier);
}

function replyOf({ id, at, usage, ...told }: CodexReply): ReplyTokens {
  const cacheRead = usage.cached_input_tokens;
  const cacheWriteShort = usage.cache_write_input_tokens;
  return {
    ...told,
    id: `codex:${id}`,
    at: new Date(at),
    tokens: {
      input: Math.max(0, usage.input_tokens - cacheRead - cacheWriteShort),
      cacheRead,
      cacheWriteShort,
      cacheWriteLong: 0,
      output: usage.output_tokens,
    },
    promptTokens: usage.input_tokens,
    region: null,
    subagentSince: null,
    skill: null,
  };
}

export class CodexRolloutMapper {
  public stateOf(
    { name, stored, meta }: ConversationRollout,
    states: ReadonlyMap<string, CodexRolloutState>,
  ): CodexRolloutState {
    const known = states.get(name) ?? null;
    return known !== null && (stored.size === null || known.end <= stored.size)
      ? known
      : {
          end: 0,
          model: null,
          speed: UNKNOWN_SPEED,
          own: !this.isFork(meta),
          searches: 0,
          pending: null,
          understood: false,
          reviewed: false,
          recorded: false,
          used: this.isFork(meta) ? null : 0,
        };
  }

  public readLine(text: string, place: RolloutPlace): void {
    if (!LINE_MARKS.some((mark) => text.includes(mark))) {
      return;
    }
    const line = codexLineSchema.safeParse(parsedLine(text));
    if (!line.success) {
      if (text.includes(RECORD_MARK)) {
        this.notRead(null, place);
      }
      return;
    }
    switch (line.data.type) {
      case "turn_context": {
        this.giveUpPending(place);
        const turn = codexTurnSchema.safeParse(line.data.payload);
        place.state.model = turn.success ? turn.data.model : null;
        break;
      }
      case "event_msg":
        this.readSettings(line.data, place);
        this.readGuardian(line.data, place);
        this.readTokenCount(line.data, place);
        this.readTurnEnd(line.data, place);
        place.state.reviewed ||=
          place.state.own &&
          codexReviewEndSchema.safeParse(line.data.payload).success;
        break;
      case "response_item":
        if (codexToolOutputSchema.safeParse(line.data.payload).success) {
          this.giveUpPending(place);
        }
        this.readInstruction(line.data, place);
        this.readAnswer(line.data, place);
        break;
      case "token_usage_record":
        this.readRecord(line.data, place);
        break;
    }
  }

  private readSettings(
    { payload }: CodexLine,
    { rollout, state }: RolloutPlace,
  ): void {
    const settings = codexSettingsSchema.safeParse(payload);
    if (!settings.success) {
      return;
    }
    const { thread_id: threadId = null, thread_settings: applied } =
      settings.data;
    if (threadId === null ? !state.own : !this.isOf(threadId, rollout)) {
      return;
    }
    state.own = true;
    state.model = applied.model;
    state.speed = speedOf(applied.service_tier ?? null);
  }

  private readInstruction(
    { payload }: CodexLine,
    { rollout: { meta, subagent }, state }: RolloutPlace,
  ): void {
    const startedAt = meta?.timestamp ?? null;
    if (
      state.speed !== UNKNOWN_SPEED ||
      startedAt === null ||
      subagent !== null ||
      this.isFork(meta)
    ) {
      return;
    }
    const instruction = codexInstructionSchema.safeParse(payload);
    const tier = instruction.success
      ? tierMarkedIn(
          instruction.data.content.map(({ text }) => text ?? "").join("\n"),
          new Date(startedAt),
        )
      : null;
    if (tier !== null) {
      state.speed = speedOf(tier);
    }
  }

  private readGuardian(
    { timestamp, payload }: CodexLine,
    place: RolloutPlace,
  ): void {
    if (!codexGuardianMarkSchema.safeParse(payload).success) {
      return;
    }
    const review = codexGuardianSchema.safeParse(payload);
    if (!review.success) {
      this.notRead(timestamp, place);
      return;
    }
    const { response_id, guardian, token_usage } = review.data;
    this.told(
      {
        id: response_id,
        at: timestamp,
        model: guardian.model,
        usage: token_usage,
        speed: UNKNOWN_SPEED,
        subagent: GUARDIAN,
        webSearches: 0,
      },
      place,
    );
  }

  private readTokenCount(
    { timestamp, payload }: CodexLine,
    place: RolloutPlace,
  ): void {
    const { state } = place;
    const told = codexTokenCountSchema.safeParse(payload);
    if (!told.success) {
      return;
    }
    const { input_tokens, output_tokens } = told.data.info.total_token_usage;
    const used = input_tokens + output_tokens;
    const grew = state.used !== null && used > state.used;
    if (state.own && grew && !state.recorded) {
      this.notRead(timestamp, place);
    }
    state.recorded &&= !grew;
    state.used = used;
  }

  private readTurnEnd(
    { timestamp, payload }: CodexLine,
    place: RolloutPlace,
  ): void {
    const { state } = place;
    const end = codexTurnEndSchema.safeParse(payload);
    if (!end.success) {
      return;
    }
    this.giveUpPending(place);
    const answered = (end.data.last_agent_message ?? "") !== "";
    if (state.own && answered && !state.understood) {
      this.notRead(timestamp, place);
    }
  }

  private giveUpPending({ state, portion }: RolloutPlace): void {
    if (state.pending !== null) {
      portion.unread = widened(portion.unread, state.pending);
      state.pending = null;
      state.searches = 0;
    }
  }

  private readAnswer(
    { timestamp, payload }: CodexLine,
    { rollout, state }: RolloutPlace,
  ): void {
    const answer = codexAnswerSchema.safeParse(payload);
    if (!state.own || !answer.success) {
      return;
    }
    if (state.reviewed && "role" in answer.data) {
      state.reviewed = false;
      return;
    }
    state.understood = true;
    state.pending = widened(state.pending, {
      from: timestamp,
      to: timestamp,
      agentVersion: rollout.meta?.cli_version ?? null,
    });
    if ("action" in answer.data && answer.data.action?.type === SEARCH_ACTION) {
      state.searches += 1;
    }
  }

  private readRecord(
    { timestamp, payload }: CodexLine,
    place: RolloutPlace,
  ): void {
    const { rollout, state } = place;
    const owner = codexOwnerSchema.safeParse(payload);
    if (owner.success && !this.isOf(owner.data.thread_id, rollout)) {
      return;
    }
    const record = codexRecordSchema.safeParse(payload);
    const model = record.success ? (record.data.model ?? state.model) : null;
    if (record.success && model !== null) {
      this.told(
        {
          id: record.data.response_id,
          at: timestamp,
          model,
          usage: record.data.usage,
          speed: state.speed,
          subagent: rollout.subagent,
          webSearches: state.searches,
        },
        place,
      );
    } else {
      this.notRead(timestamp, place);
    }
    state.own = true;
    state.understood = true;
    state.recorded = true;
    state.pending = null;
    state.searches = 0;
  }

  private isFork(meta: RolloutMeta | null): boolean {
    return (meta?.forked_from_id ?? null) !== null;
  }

  private isOf(threadId: string, { meta }: ConversationRollout): boolean {
    return meta === null || meta.id === threadId;
  }

  private told(reply: CodexReply, { portion }: RolloutPlace): void {
    portion.replies.push(replyOf(reply));
    portion.lastToldAt = laterOf(portion.lastToldAt ?? reply.at, reply.at);
  }

  private notRead(at: string | null, { rollout, portion }: RolloutPlace): void {
    portion.unread = widened(portion.unread, {
      from: at,
      to: at,
      agentVersion: rollout.meta?.cli_version ?? null,
    });
  }
}
