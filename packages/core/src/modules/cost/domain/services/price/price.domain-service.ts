import { Injectable } from "@nestjs/common";
import type {
  AgentPrices,
  ModelPrice,
  ReplyTokens,
  TokenCounts,
} from "@repo/core/modules/agent-provider/domain/agent/agent-cost.types";

export type PricedReply = Pick<
  ReplyTokens,
  | "at"
  | "model"
  | "promptTokens"
  | "region"
  | "speed"
  | "tokens"
  | "webSearches"
>;

const NANOS_PER_USD = 1_000_000_000;
const NANOS_PER_TOKEN_AT_ONE_USD_A_MILLION = 1000;

@Injectable()
export class PriceDomainService {
  public nanosOf(
    reply: PricedReply,
    prices: AgentPrices | null,
  ): number | null {
    const price = prices === null ? null : this.priceOf(reply, prices);
    if (prices === null || price === null) {
      return null;
    }
    const { tokens, webSearches, region } = reply;
    const atOneUsdAMillion =
      tokens.input * price.input +
      tokens.cacheRead * price.cacheRead +
      tokens.cacheWriteShort * price.cacheWriteShort +
      tokens.cacheWriteLong * price.cacheWriteLong +
      tokens.output * price.output;
    const factor = region === null ? 1 : (prices.regionFactors[region] ?? 1);
    return Math.round(
      atOneUsdAMillion * NANOS_PER_TOKEN_AT_ONE_USD_A_MILLION * factor +
        webSearches * prices.webSearchUsd * NANOS_PER_USD,
    );
  }

  private priceOf(
    { model, at, speed, promptTokens }: PricedReply,
    { models, pricedModelOf }: AgentPrices,
  ): TokenCounts | null {
    const name = pricedModelOf(model);
    const price = this.priceAt(
      models.filter((known) => known.model === name && known.speed === speed),
      at,
    );
    if (price === null) {
      return null;
    }
    return price.above !== null && promptTokens > price.above.promptTokens
      ? price.above.perMillion
      : price.perMillion;
  }

  private priceAt(prices: readonly ModelPrice[], at: Date): ModelPrice | null {
    const byDate = prices.toSorted((one, other) =>
      one.from.localeCompare(other.from),
    );
    const latest = byDate.findLast(
      ({ from }) => Date.parse(from) <= at.getTime(),
    );
    return latest ?? byDate[0] ?? null;
  }
}
