import { CostExchangeAggregate } from "@repo/core/modules/cost/domain/cost-exchange/cost-exchange.aggregate";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-10T09:00:00.000Z");

function opened(): CostExchangeAggregate {
  return CostExchangeAggregate.open({
    orgId: "northwind",
    memberId: "marie",
    resentAt: null,
    at: AT,
  });
}

describe("CostExchangeAggregate", () => {
  it("goes on from the last page while it asks for the same costs, and starts over otherwise", () => {
    const exchange = opened();
    exchange.received({ who: "everyone", cursor: 12, slots: [] }, AT);

    expect(exchange.cursorFor("everyone")).toBe(12);
    expect(exchange.cursorFor("me")).toBe(0);
    expect(exchange.pulledAt).toEqual(AT);
  });

  it("starts over when the member no longer reads the costs of everyone", () => {
    const exchange = opened();
    exchange.received({ who: "everyone", cursor: 12, slots: [] }, AT);
    exchange.narrow(AT);

    expect(exchange.who).toBe("me");
    expect(exchange.cursorFor("me")).toBe(0);
  });
});
