import type {
  AgentPrices,
  ModelPrice,
  TokenCounts,
} from "@repo/core/modules/agent-provider/domain/agent/agent-cost.types";

type Row = readonly [
  input: number,
  cacheRead: number,
  cacheWriteShort: number,
  cacheWriteLong: number,
  output: number,
];

interface OpenAiPrice {
  from: string;
  row: Row;
  above: Row;
  speeds: readonly SpeedRate[];
}

interface SpeedRate {
  speed: string;
  from: string | null;
  times: number;
  longPrompts: boolean;
}

const MODEL_NAME = /^gpt-(?<version>[\d.]+)(?:-(?<family>[a-z]+))?$/u;

const LONG_PROMPT = 272_000;

const STANDARD: SpeedRate = {
  speed: "standard",
  from: null,
  times: 1,
  longPrompts: true,
};
const FAST: SpeedRate = {
  speed: "fast",
  from: null,
  times: 2,
  longPrompts: true,
};
const FAST_FOR_SHORT_PROMPTS: SpeedRate = {
  speed: "fast",
  from: null,
  times: 2.5,
  longPrompts: false,
};
const FLEX: SpeedRate = {
  speed: "flex",
  from: null,
  times: 0.5,
  longPrompts: true,
};
const ULTRAFAST: SpeedRate = {
  speed: "ultrafast",
  from: null,
  times: 6,
  longPrompts: true,
};
const ULTRAFAST_AT_FIRST: SpeedRate = {
  speed: "ultrafast",
  from: null,
  times: 3,
  longPrompts: true,
};
const ULTRAFAST_LATER: SpeedRate = { ...ULTRAFAST, from: "2027-03-01" };

function perMillion(row: Row, times: number): TokenCounts {
  const [input, cacheRead, cacheWriteShort, cacheWriteLong, output] = row;
  return {
    input: input * times,
    cacheRead: cacheRead * times,
    cacheWriteShort: cacheWriteShort * times,
    cacheWriteLong: cacheWriteLong * times,
    output: output * times,
  };
}

function prices(
  model: string,
  { from, row, above, speeds }: OpenAiPrice,
): ModelPrice[] {
  return speeds.map(({ speed, times, from: since, longPrompts }) => ({
    model,
    speed,
    from: since ?? from,
    perMillion: perMillion(row, times),
    above: {
      promptTokens: LONG_PROMPT,
      perMillion: longPrompts ? perMillion(above, times) : null,
    },
  }));
}

const MODEL_PRICES: readonly ModelPrice[] = [
  ...prices("gpt-6.3-astra", {
    from: "2026-12-11",
    row: [8, 0.4, 10, 20, 40],
    above: [16, 0.8, 20, 40, 60],
    speeds: [STANDARD, FAST],
  }),
  ...prices("gpt-6.2-astra", {
    from: "2026-11-17",
    row: [8, 0.4, 10, 20, 40],
    above: [16, 0.8, 20, 40, 60],
    speeds: [STANDARD, FAST, ULTRAFAST_AT_FIRST, ULTRAFAST_LATER],
  }),
  ...prices("gpt-6.2-sol", {
    from: "2026-11-17",
    row: [2, 0.1, 2.5, 5, 10],
    above: [4, 0.2, 5, 10, 15],
    speeds: [STANDARD, FAST, ULTRAFAST_AT_FIRST, ULTRAFAST_LATER],
  }),
  ...prices("gpt-6.1-terra", {
    from: "2026-10-26",
    row: [1, 0.05, 1.25, 2.5, 5],
    above: [2, 0.1, 2.5, 5, 7.5],
    speeds: [STANDARD, FAST, FLEX],
  }),
  ...prices("gpt-6.1-sol", {
    from: "2026-09-29",
    row: [2, 0.1, 2.5, 5, 10],
    above: [4, 0.2, 5, 10, 15],
    speeds: [STANDARD, FAST, FLEX, ULTRAFAST],
  }),
  ...prices("gpt-6-sol", {
    from: "2026-09-22",
    row: [2, 0.2, 2.5, 5, 10],
    above: [4, 0.4, 5, 10, 15],
    speeds: [STANDARD, FAST, FLEX],
  }),
  ...prices("gpt-6-luna", {
    from: "2026-09-22",
    row: [0.1, 0.01, 0.125, 0.25, 0.5],
    above: [0.2, 0.02, 0.25, 0.5, 0.75],
    speeds: [STANDARD, FAST, FLEX],
  }),
  ...prices("gpt-6-astra", {
    from: "2026-09-03",
    row: [10, 1, 12.5, 25, 50],
    above: [20, 2, 25, 50, 75],
    speeds: [STANDARD, FAST, FLEX, ULTRAFAST],
  }),
  ...prices("gpt-5.6-sol", {
    from: "2026-11-22",
    row: [5, 0.5, 6.25, 12.5, 30],
    above: [10, 1, 12.5, 25, 45],
    speeds: [STANDARD, FAST, FLEX],
  }),
  ...prices("gpt-5.6-terra", {
    from: "2026-07-30",
    row: [2, 0.2, 2.5, 5, 12],
    above: [4, 0.4, 5, 10, 18],
    speeds: [STANDARD, FAST, FLEX],
  }),
  ...prices("gpt-5.6-luna", {
    from: "2026-07-30",
    row: [0.2, 0.02, 0.25, 0.5, 1.2],
    above: [0.4, 0.04, 0.5, 1, 1.8],
    speeds: [STANDARD, FAST, FLEX],
  }),
  ...prices("gpt-5.5", {
    from: "2026-04-24",
    row: [5, 0.5, 5, 5, 30],
    above: [10, 1, 10, 10, 45],
    speeds: [STANDARD, FAST_FOR_SHORT_PROMPTS, FLEX],
  }),
];

export const CODEX_PRICES: AgentPrices = {
  models: MODEL_PRICES,
  webSearchUsd: 0.01,
  regionFactors: {},
  pricedModelOf: (model) => model,
};

export function codexModelNameOf(model: string): string | null {
  const read = MODEL_NAME.exec(model)?.groups ?? null;
  if (read === null) {
    return null;
  }
  const { version = "", family = "" } = read;
  return `GPT-${version} ${family.slice(0, 1).toUpperCase()}${family.slice(1)}`.trimEnd();
}
