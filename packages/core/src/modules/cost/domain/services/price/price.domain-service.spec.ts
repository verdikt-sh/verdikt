import type { AgentPrices } from "@repo/core/modules/agent-provider/domain/agent/agent-cost.types";
import { CLAUDE_PRICES } from "@repo/core/modules/claude-code/domain/claude-price/claude-price.catalog";
import { CODEX_PRICES } from "@repo/core/modules/codex/domain/codex-price/codex-price.catalog";
import {
  type PricedReply,
  PriceDomainService,
} from "@repo/core/modules/cost/domain/services/price/price.domain-service";
import { GROK_PRICES } from "@repo/core/modules/grok/domain/grok-price/grok-price.catalog";
import { describe, expect, it } from "vitest";

const NOTHING = {
  input: 0,
  cacheRead: 0,
  cacheWriteShort: 0,
  cacheWriteLong: 0,
  output: 0,
};
const MILLION = 1_000_000;

function pricesOf(model: string): AgentPrices {
  if (model.startsWith("gpt")) {
    return CODEX_PRICES;
  }
  return /^(?:grok|composer)-/u.test(model) ? GROK_PRICES : CLAUDE_PRICES;
}

function usdOf(
  tokens: Partial<PricedReply["tokens"]>,
  given: Partial<Omit<PricedReply, "tokens">> = {},
): number | null {
  const { model = "claude-opus-5-6" } = given;
  const reply = {
    model,
    at: new Date("2026-12-24T10:00:00.000Z"),
    speed: "standard",
    region: null,
    promptTokens: 1000,
    webSearches: 0,
    ...given,
    tokens: { ...NOTHING, ...tokens },
  };
  const nanos = new PriceDomainService().nanosOf(reply, pricesOf(model));
  return nanos === null ? null : nanos / 1_000_000_000;
}

describe("PriceDomainService", () => {
  it("prices each of the five counts at its own rate", () => {
    expect(usdOf({ input: MILLION })).toBe(4);
    expect(usdOf({ cacheRead: MILLION })).toBe(0.2);
    expect(usdOf({ cacheWriteShort: MILLION })).toBe(5);
    expect(usdOf({ cacheWriteLong: MILLION })).toBe(8);
    expect(usdOf({ output: MILLION })).toBe(20);
    expect(
      usdOf({
        input: 1000,
        cacheRead: 40_000,
        cacheWriteShort: 2000,
        output: 500,
      }),
    ).toBe(0.032);
  });

  it("prices a reply at the price of its day", () => {
    const sonnet = { model: "claude-sonnet-5-5" };
    const before = new Date("2026-10-06T23:59:59.999Z");
    const after = new Date("2026-10-07T00:00:00.000Z");

    expect(usdOf({ cacheRead: MILLION }, { ...sonnet, at: before })).toBe(0.2);
    expect(usdOf({ cacheRead: MILLION }, { ...sonnet, at: after })).toBe(0.1);
  });

  it("prices a reply dated before the first price of its model at that first price", () => {
    const early = new Date("2026-09-01T00:00:00.000Z");

    expect(
      usdOf({ cacheRead: MILLION }, { model: "claude-sonnet-5-5", at: early }),
    ).toBe(0.2);
  });

  it("adds the web searches to the tokens", () => {
    expect(usdOf({ input: MILLION }, { webSearches: 3 })).toBe(4.03);
  });

  it("prices a fast reply at the fast rate", () => {
    expect(usdOf({ output: MILLION }, { speed: "fast" })).toBe(40);
  });

  it("adds a tenth to the tokens of a reply kept in the United States, not to its searches", () => {
    expect(usdOf({ input: MILLION }, { region: "us", webSearches: 1 })).toBe(
      4.41,
    );
    expect(usdOf({ input: MILLION }, { region: "global" })).toBe(4);
  });

  it("prices a long prompt at the rate above its limit", () => {
    const haiku = { model: "claude-haiku-5-5" };

    expect(usdOf({ input: MILLION }, { ...haiku, promptTokens: 100_000 })).toBe(
      0.1,
    );
    expect(usdOf({ input: MILLION }, { ...haiku, promptTokens: 100_001 })).toBe(
      0.5,
    );
  });

  it("reads a dated snapshot and the long context mark as their model", () => {
    expect(
      usdOf({ input: MILLION }, { model: "claude-haiku-4-5-20251001" }),
    ).toBe(1);
    expect(usdOf({ input: MILLION }, { model: "claude-opus-5-6[1m]" })).toBe(4);
  });

  it("prices a reply of Codex at the public price of its model, its speed and the length of its prompt", () => {
    const sol = { model: "gpt-6.2-sol" };
    const long = { ...sol, promptTokens: 272_001 };

    expect(usdOf({ input: MILLION }, sol)).toBe(2);
    expect(usdOf({ cacheRead: MILLION }, sol)).toBe(0.1);
    expect(usdOf({ cacheWriteShort: MILLION }, sol)).toBe(2.5);
    expect(usdOf({ output: MILLION }, sol)).toBe(10);
    expect(usdOf({ output: MILLION }, { ...sol, speed: "fast" })).toBe(20);
    expect(usdOf({ output: MILLION }, { ...sol, promptTokens: 272_000 })).toBe(
      10,
    );
    expect(usdOf({ input: MILLION }, long)).toBe(4);
    expect(usdOf({ output: MILLION }, { ...long, speed: "fast" })).toBe(30);
    expect(
      usdOf({ output: MILLION }, { model: "gpt-6-luna", speed: "flex" }),
    ).toBe(0.25);
  });

  it("prices a reply of Grok at the public price of its model and the length of its prompt", () => {
    const grok = { model: "grok-4.7-latest", promptTokens: 199_999 };
    const long = { ...grok, promptTokens: 200_000 };

    expect(usdOf({ input: MILLION }, grok)).toBe(2);
    expect(usdOf({ cacheRead: MILLION }, grok)).toBe(0.5);
    expect(usdOf({ output: MILLION }, grok)).toBe(6);
    expect(usdOf({ input: MILLION }, long)).toBe(4);
    expect(usdOf({ output: MILLION }, long)).toBe(12);
    expect(usdOf({ cacheRead: MILLION }, { model: "grok-4.5" })).toBe(0.3);
    expect(usdOf({ cacheRead: MILLION }, { model: "composer-2.5" })).toBe(0.2);
    expect(usdOf({ input: MILLION }, { model: "composer-3" })).toBeNull();
  });

  it("prices a fast reply only for the prompts its speed has a public price for", () => {
    const fast = { model: "gpt-5.5", speed: "fast", promptTokens: 272_000 };

    expect(usdOf({ input: MILLION }, fast)).toBe(12.5);
    expect(usdOf({ cacheRead: MILLION }, fast)).toBe(1.25);
    expect(usdOf({ output: MILLION }, fast)).toBe(75);
    expect(
      usdOf({ input: MILLION }, { ...fast, promptTokens: 272_001 }),
    ).toBeNull();
  });

  it("prices an ultrafast reply of Codex at the rate of its day", () => {
    const ultrafast = { model: "gpt-6.2-astra", speed: "ultrafast" };
    const later = new Date("2027-03-01T12:00:00.000Z");

    expect(usdOf({ input: MILLION }, ultrafast)).toBe(24);
    expect(usdOf({ input: MILLION }, { ...ultrafast, at: later })).toBe(48);
  });

  it("prices nothing for an agent that gives no price", () => {
    const reply = {
      model: "claude-opus-5-6",
      at: new Date("2026-12-24T10:00:00.000Z"),
      speed: "standard",
      region: null,
      promptTokens: 1000,
      webSearches: 1,
      tokens: { ...NOTHING, input: MILLION },
    };

    expect(new PriceDomainService().nanosOf(reply, null)).toBeNull();
  });

  it("never prices a model or a speed the catalog does not hold", () => {
    expect(usdOf({ input: MILLION }, { model: "claude-opus-9" })).toBeNull();
    expect(usdOf({ input: MILLION }, { speed: "flex" })).toBeNull();
    expect(
      usdOf({ input: MILLION }, { model: "claude-haiku-5-5", speed: "fast" }),
    ).toBeNull();
    expect(
      usdOf({ input: MILLION }, { model: "gpt-6.2-sol", speed: "flex" }),
    ).toBeNull();
    expect(
      usdOf({ input: MILLION }, { model: "gpt-6.2-sol", speed: "unknown" }),
    ).toBeNull();
  });
});
