import type { TokenCounts } from "@repo/core/modules/cost/domain/token-reading/token-reading.types";

export interface ModelPrice {
  model: string;
  speed: string;
  from: string;
  perMillion: TokenCounts;
  above: { promptTokens: number; perMillion: TokenCounts | null } | null;
}

type Row = readonly [
  input: number,
  cacheRead: number,
  cacheWriteShort: number,
  cacheWriteLong: number,
  output: number,
];

export const WEB_SEARCH_USD = 0.01;

export const REGION_FACTORS: Readonly<Record<string, number>> = { us: 1.1 };

const STANDARD = "standard";
const FAST = "fast";

const HAIKU_LONG_PROMPT = 100_000;

function perMillion([
  input,
  cacheRead,
  cacheWriteShort,
  cacheWriteLong,
  output,
]: Row): TokenCounts {
  return { input, cacheRead, cacheWriteShort, cacheWriteLong, output };
}

function price(
  model: string,
  { from, row, above }: { from: string; row: Row; above?: Row },
): ModelPrice {
  return {
    model,
    speed: STANDARD,
    from,
    perMillion: perMillion(row),
    above:
      above === undefined
        ? null
        : { promptTokens: HAIKU_LONG_PROMPT, perMillion: perMillion(above) },
  };
}

function fast(model: string, given: { from: string; row: Row }): ModelPrice {
  return { ...price(model, given), speed: FAST };
}

export const PRICE_CATALOG: readonly ModelPrice[] = [
  price("claude-fable-5-2", { from: "2026-11-09", row: [8, 0.2, 10, 16, 40] }),
  price("claude-mythos-5-2", { from: "2026-11-09", row: [8, 0.2, 10, 16, 40] }),
  price("claude-fable-5-1", {
    from: "2026-09-01",
    row: [10, 0.25, 12.5, 20, 50],
  }),
  price("claude-mythos-5-1", {
    from: "2026-09-01",
    row: [10, 0.25, 12.5, 20, 50],
  }),
  price("claude-fable-5", { from: "2026-06-09", row: [10, 1, 12.5, 20, 50] }),
  price("claude-mythos-5", { from: "2026-06-09", row: [10, 1, 12.5, 20, 50] }),
  price("claude-opus-5-6", { from: "2026-12-21", row: [4, 0.2, 5, 8, 20] }),
  price("claude-opus-5-5", { from: "2026-09-22", row: [4, 0.2, 5, 8, 20] }),
  price("claude-opus-5", { from: "2026-07-24", row: [5, 0.5, 6.25, 10, 25] }),
  price("claude-opus-4-8", { from: "2026-05-28", row: [5, 0.5, 6.25, 10, 25] }),
  price("claude-opus-4-7", { from: "2026-04-16", row: [5, 0.5, 6.25, 10, 25] }),
  price("claude-opus-4-6", { from: "2026-02-05", row: [5, 0.5, 6.25, 10, 25] }),
  price("claude-opus-4-5", { from: "2025-11-24", row: [5, 0.5, 6.25, 10, 25] }),
  price("claude-sonnet-5-6", { from: "2026-12-21", row: [2, 0.1, 2.5, 4, 10] }),
  price("claude-sonnet-5-5", { from: "2026-10-07", row: [2, 0.1, 2.5, 4, 10] }),
  price("claude-sonnet-5-5", { from: "2026-09-28", row: [2, 0.2, 2.5, 4, 10] }),
  price("claude-sonnet-5", { from: "2026-06-30", row: [2, 0.2, 2.5, 4, 10] }),
  price("claude-sonnet-4-6", {
    from: "2026-02-17",
    row: [3, 0.3, 3.75, 6, 15],
  }),
  price("claude-sonnet-4-5", {
    from: "2025-09-29",
    row: [3, 0.3, 3.75, 6, 15],
  }),
  price("claude-haiku-5-5", {
    from: "2026-10-07",
    row: [0.1, 0.01, 0.125, 0.2, 0.5],
    above: [0.5, 0.05, 0.625, 1, 2.5],
  }),
  price("claude-haiku-4-5", { from: "2025-10-15", row: [1, 0.1, 1.25, 2, 5] }),
  fast("claude-fable-5-2", { from: "2026-11-09", row: [16, 0.4, 20, 32, 80] }),
  fast("claude-mythos-5-2", { from: "2026-11-09", row: [16, 0.4, 20, 32, 80] }),
  fast("claude-opus-5-6", { from: "2026-12-21", row: [8, 0.4, 10, 16, 40] }),
  fast("claude-opus-5-5", { from: "2026-09-22", row: [8, 0.4, 10, 16, 40] }),
  fast("claude-opus-5", { from: "2026-07-24", row: [10, 1, 12.5, 20, 50] }),
];
