import type {
  AgentPrices,
  ModelPrice,
  TokenCounts,
} from "@repo/core/modules/agent-provider/domain/agent/agent-cost.types";

type Row = readonly [input: number, cacheRead: number, output: number];

const READ_ON = "2026-12-28";

const LAST_SHORT_PROMPT = 199_999;

const LATEST_MARK = /-latest$/u;

const MODEL_NAME = /^(?<family>grok|composer)-(?<version>\d+(?:\.\d+)*)$/u;

function perMillion([input, cacheRead, output]: Row): TokenCounts {
  return {
    input,
    cacheRead,
    cacheWriteShort: input,
    cacheWriteLong: input,
    output,
  };
}

function price(
  model: string,
  { row, above }: { row: Row; above: Row | null },
): ModelPrice {
  return {
    model,
    speed: "standard",
    from: READ_ON,
    perMillion: perMillion(row),
    above:
      above === null
        ? null
        : { promptTokens: LAST_SHORT_PROMPT, perMillion: perMillion(above) },
  };
}

const MODEL_PRICES: readonly ModelPrice[] = [
  price("grok-4.7", { row: [2, 0.5, 6], above: [4, 1, 12] }),
  price("grok-4.6", { row: [2, 0.5, 6], above: [4, 1, 12] }),
  price("grok-4.5", { row: [2, 0.3, 6], above: [4, 0.6, 12] }),
  price("grok-4.3", { row: [1.25, 0.2, 2.5], above: [2.5, 0.4, 5] }),
  price("composer-2.5", { row: [0.5, 0.2, 2.5], above: null }),
];

function pricedModelOf(model: string): string {
  return model.replace(LATEST_MARK, "");
}

export const GROK_PRICES: AgentPrices = {
  models: MODEL_PRICES,
  webSearchUsd: 0,
  regionFactors: {},
  pricedModelOf,
};

export function grokModelNameOf(model: string): string | null {
  const read = MODEL_NAME.exec(pricedModelOf(model))?.groups ?? null;
  if (read === null) {
    return null;
  }
  const { family = "", version = "" } = read;
  return `${family.slice(0, 1).toUpperCase()}${family.slice(1)} ${version}`;
}
