import { Injectable } from "@nestjs/common";
import { OPENAI_PRICE_CATALOG } from "@repo/core/modules/cost/domain/price/openai-price.catalog";
import {
  type ModelPrice,
  PRICE_CATALOG,
  REGION_FACTORS,
  WEB_SEARCH_USD,
} from "@repo/core/modules/cost/domain/price/price.catalog";
import type {
  ReplyTokens,
  TokenCounts,
} from "@repo/core/modules/cost/domain/token-reading/token-reading.types";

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

const PRICES: readonly ModelPrice[] = [
  ...PRICE_CATALOG,
  ...OPENAI_PRICE_CATALOG,
];
const NANOS_PER_USD = 1_000_000_000;
const NANOS_PER_TOKEN_AT_ONE_USD_A_MILLION = 1000;
const LONG_CONTEXT_MARK = /\[[^\]]*\]$/u;
const SNAPSHOT_DATE = /-20\d{6}$/u;

@Injectable()
export class PriceDomainService {
  public nanosOf(reply: PricedReply): number | null {
    const price = this.priceOf(reply);
    if (price === null) {
      return null;
    }
    const { tokens, webSearches, region } = reply;
    const atOneUsdAMillion =
      tokens.input * price.input +
      tokens.cacheRead * price.cacheRead +
      tokens.cacheWriteShort * price.cacheWriteShort +
      tokens.cacheWriteLong * price.cacheWriteLong +
      tokens.output * price.output;
    const factor = region === null ? 1 : (REGION_FACTORS[region] ?? 1);
    return Math.round(
      atOneUsdAMillion * NANOS_PER_TOKEN_AT_ONE_USD_A_MILLION * factor +
        webSearches * WEB_SEARCH_USD * NANOS_PER_USD,
    );
  }

  private priceOf({
    model,
    at,
    speed,
    promptTokens,
  }: PricedReply): TokenCounts | null {
    const name = model
      .replace(LONG_CONTEXT_MARK, "")
      .replace(SNAPSHOT_DATE, "");
    const price = this.priceAt(
      PRICES.filter((known) => known.model === name && known.speed === speed),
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
