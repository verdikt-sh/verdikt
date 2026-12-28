import { describe, expect, it } from "vitest";

import { agentSignInSchema } from "./agent-provider.contract.js";

describe("agentSignInSchema", () => {
  it("takes an agent that cannot tell its sign-in", () => {
    const untold = { state: "unknown", command: null };

    expect(agentSignInSchema.parse(untold)).toEqual(untold);
  });

  it("refuses a state it does not know", () => {
    expect(
      agentSignInSchema.safeParse({ state: "expired", command: null }).success,
    ).toBe(false);
  });
});
