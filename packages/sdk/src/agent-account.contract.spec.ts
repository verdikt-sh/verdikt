import { describe, expect, it } from "vitest";

import {
  accountSpaceIdSchema,
  agentAccountOverviewSchema,
  enterAccountCodeInputSchema,
} from "./agent-account.contract.js";

const ORG = "0197a6f0-0000-7000-8000-000000000001";

describe("agentAccountContract", () => {
  it("knows a space as Personal or the id of an organisation", () => {
    expect(accountSpaceIdSchema.safeParse("personal").success).toBe(true);
    expect(accountSpaceIdSchema.safeParse(ORG).success).toBe(true);
    expect(accountSpaceIdSchema.safeParse("northwind").success).toBe(false);
  });

  it("trims a pasted code and refuses an empty one", () => {
    expect(
      enterAccountCodeInputSchema.parse({ accountId: "a", code: " 42#x \n" }),
    ).toEqual({ accountId: "a", code: "42#x" });
    expect(
      enterAccountCodeInputSchema.safeParse({ accountId: "a", code: " " })
        .success,
    ).toBe(false);
  });

  it("shows a space whose account is to choose and a session that waits", () => {
    const overview = {
      accounts: [],
      adding: [
        {
          accountId: "0190a3c2-7b1e-7c00-9000-00000000f001",
          provider: "codex",
        },
      ],
      spaces: [{ spaceId: ORG, provider: "claude", accountId: null }],
      sessions: [
        {
          sessionId: "s",
          accountId: null,
          nextAccountId: null,
          waiting: "not-chosen",
          choice: null,
        },
      ],
    };
    expect(agentAccountOverviewSchema.parse(overview)).toEqual(overview);
  });
});
