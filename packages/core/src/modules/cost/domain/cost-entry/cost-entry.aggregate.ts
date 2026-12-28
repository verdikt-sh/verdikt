import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { CostPlace } from "@repo/core/modules/cost/domain/cost-place/cost-place.types";
import type {
  ReplyTokens,
  TokenCounts,
} from "@repo/core/modules/cost/domain/token-reading/token-reading.types";

const SLOT_MS = 15 * 60 * 1000;

type CountedReply = Omit<
  ReplyTokens,
  "at" | "id" | "model" | "skill" | "subagentSince"
>;

interface CostEntryProps {
  place: CostPlace;
  at: Date;
  counted: CountedReply;
  usdNanos: number | null;
}

interface NewCostEntry {
  place: CostPlace;
  reply: ReplyTokens;
}

function highest(one: TokenCounts, other: TokenCounts): TokenCounts {
  return {
    input: Math.max(one.input, other.input),
    cacheRead: Math.max(one.cacheRead, other.cacheRead),
    cacheWriteShort: Math.max(one.cacheWriteShort, other.cacheWriteShort),
    cacheWriteLong: Math.max(one.cacheWriteLong, other.cacheWriteLong),
    output: Math.max(one.output, other.output),
  };
}

function isSame(one: TokenCounts, other: TokenCounts): boolean {
  return (
    one.input === other.input &&
    one.cacheRead === other.cacheRead &&
    one.cacheWriteShort === other.cacheWriteShort &&
    one.cacheWriteLong === other.cacheWriteLong &&
    one.output === other.output
  );
}

export class CostEntryAggregate extends Entity<CostEntryProps> {
  public static record({ place, reply }: NewCostEntry): CostEntryAggregate {
    const {
      id,
      at,
      model: _model,
      skill: _skill,
      subagentSince: _since,
      ...counted
    } = reply;
    return new CostEntryAggregate({
      id,
      props: { place, at, counted, usdNanos: null },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get place(): CostPlace {
    return this.props.place;
  }

  public get at(): Date {
    return this.props.at;
  }

  public get slotAt(): Date {
    return new Date(Math.floor(this.at.getTime() / SLOT_MS) * SLOT_MS);
  }

  public get counted(): CountedReply {
    return this.props.counted;
  }

  public get usdNanos(): number | null {
    return this.props.usdNanos;
  }

  public raise(sessionId: string, reply: CountedReply): boolean {
    const { place, counted } = this.props;
    if (place.sessionId !== sessionId) {
      return false;
    }
    const tokens = highest(counted.tokens, reply.tokens);
    const promptTokens = Math.max(counted.promptTokens, reply.promptTokens);
    const webSearches = Math.max(counted.webSearches, reply.webSearches);
    if (
      isSame(tokens, counted.tokens) &&
      promptTokens === counted.promptTokens &&
      webSearches === counted.webSearches
    ) {
      return false;
    }
    this.props.counted = { ...counted, tokens, promptTokens, webSearches };
    return true;
  }

  public priced(usdNanos: number | null): void {
    this.props.usdNanos = usdNanos;
  }
}
