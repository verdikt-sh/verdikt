import type { SessionChoice } from "@repo/core/modules/agent-account/domain/agent-account.types";
import { AccountResolutionDomainService } from "@repo/core/modules/agent-account/domain/services/account-resolution/account-resolution.domain-service";
import { describe, expect, it } from "vitest";

const resolution = new AccountResolutionDomainService();
const OWN_ACCOUNT_ID = "own-codex";
const SEVERAL = [OWN_ACCOUNT_ID, "work"];
const NONE: ReadonlyMap<string, string | null> = new Map();

describe("AccountResolutionDomainService", () => {
  it.each(["personal", "org"])(
    "starts %s with the only account, even where one is to choose",
    (spaceId) => {
      const accountIds = [OWN_ACCOUNT_ID];
      expect(
        resolution.ofSpace(spaceId, {
          ownId: OWN_ACCOUNT_ID,
          accountIds,
          spaces: new Map([[spaceId, null]]),
        }),
      ).toBe(OWN_ACCOUNT_ID);
    },
  );

  it("starts Personal with the own account until another is chosen", () => {
    const known = { ownId: OWN_ACCOUNT_ID, accountIds: SEVERAL, spaces: NONE };
    expect(resolution.ofSpace("personal", known)).toBe(OWN_ACCOUNT_ID);
    expect(
      resolution.ofSpace("personal", {
        ...known,
        spaces: new Map([["personal", "work"]]),
      }),
    ).toBe("work");
  });

  it("asks for the account of an organisation nobody chose one for", () => {
    expect(
      resolution.ofSpace("org", {
        ownId: OWN_ACCOUNT_ID,
        accountIds: SEVERAL,
        spaces: NONE,
      }),
    ).toBeNull();
  });

  it("asks again once the account of a space is gone", () => {
    expect(
      resolution.ofSpace("org", {
        ownId: OWN_ACCOUNT_ID,
        accountIds: SEVERAL,
        spaces: new Map([["org", "gone"]]),
      }),
    ).toBeNull();
  });

  const choice: SessionChoice = {
    sessionId: "s",
    taskId: "t",
    spaceId: "org",
    accountId: "work",
    state: "kept",
  };
  const known = {
    ownId: OWN_ACCOUNT_ID,
    accountIds: SEVERAL,
    spaces: new Map([["org", OWN_ACCOUNT_ID]]),
  };

  it("keeps a session on the account chosen for it", () => {
    expect(resolution.ofSession({ spaceId: "org", choice }, known)).toBe(
      "work",
    );
  });

  it("forgets that choice once the task is in another space", () => {
    expect(resolution.ofSession({ spaceId: "personal", choice }, known)).toBe(
      OWN_ACCOUNT_ID,
    );
  });
});
