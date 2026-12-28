import type { AgentAccountOverview } from "@repo/sdk/agent-account";
import { expect, it } from "vitest";

import {
  account,
  HOME_ACCOUNT,
  CODEX_HOME_ACCOUNT,
  CODEX_WORK_ACCOUNT,
  overviewOf,
  withCodex,
  WORK_ACCOUNT,
} from "~/__tests__/agent-accounts";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import {
  accountName,
  accountsOfAgent,
  accountsTextOf,
  accountOfSpace,
  hasAccountToChoose,
  hasSeveralAccounts,
  listedAccounts,
  planOf,
  runningOn,
} from "~/lib/agent-accounts";

const ADDING = account({ id: "adding", email: null, signingIn: true });

it("counts an account only once its first sign-in is over", () => {
  const overview = overviewOf({ accounts: [HOME_ACCOUNT, ADDING] });

  expect(listedAccounts(overview)).toEqual([HOME_ACCOUNT]);
  expect(hasSeveralAccounts(overview)).toBe(false);
  expect(hasSeveralAccounts(null)).toBe(false);
});

it("gives the account of Personal and of an organisation", () => {
  const overview = overviewOf({
    spaces: { personal: HOME_ACCOUNT.id, [NORTHWIND_ID]: WORK_ACCOUNT.id },
  });

  expect(accountOfSpace(overview, null)).toEqual(HOME_ACCOUNT);
  expect(accountOfSpace(overview, NORTHWIND_ID)).toEqual(WORK_ACCOUNT);
});

it.each<{
  when: string;
  accounts: AgentAccountOverview["accounts"];
  bound: string | null;
  asks: boolean;
}>([
  {
    when: "several accounts and none chosen",
    accounts: [HOME_ACCOUNT, WORK_ACCOUNT],
    bound: null,
    asks: true,
  },
  {
    when: "an account already chosen",
    accounts: [HOME_ACCOUNT, WORK_ACCOUNT],
    bound: WORK_ACCOUNT.id,
    asks: false,
  },
  {
    when: "a single account",
    accounts: [HOME_ACCOUNT],
    bound: null,
    asks: false,
  },
])("with $when, asks for one: $asks", ({ accounts, bound, asks }) => {
  const overview = overviewOf({ accounts, spaces: { [NORTHWIND_ID]: bound } });

  expect(hasAccountToChoose(overview, NORTHWIND_ID)).toBe(asks);
});

it("asks nothing for a space the host said nothing about", () => {
  expect(hasAccountToChoose(overviewOf({ spaces: {} }), NORTHWIND_ID)).toBe(
    false,
  );
});

it("names the terminal's account when its email could not be read", () => {
  expect(accountName({ ...HOME_ACCOUNT, email: null })).toBe(
    "Your terminal's account",
  );
  expect(accountName(WORK_ACCOUNT)).toBe("robin@acme.example.com");
});

it("writes a plan as a name", () => {
  expect(planOf(account({ plan: "team" }))).toBe("Team");
  expect(planOf(account({ plan: null }))).toBeNull();
});

it("counts the sessions running on an account, not those that wait for it", () => {
  const session = {
    accountId: WORK_ACCOUNT.id,
    nextAccountId: WORK_ACCOUNT.id,
    waiting: null,
    choice: null,
  };
  const overview = overviewOf({
    sessions: [
      { ...session, sessionId: "one" },
      { ...session, sessionId: "two", waiting: "signed-out" },
      { ...session, sessionId: "three", accountId: HOME_ACCOUNT.id },
    ],
  });

  expect(runningOn(overview, WORK_ACCOUNT.id)).toBe(1);
});

it("keeps the accounts and the spaces of one agent", () => {
  const theirs = account({ id: "theirs", provider: "codex" });
  const overview = overviewOf({ accounts: [HOME_ACCOUNT, theirs] });

  expect(accountsOfAgent(overview, "codex")).toMatchObject({
    accounts: [theirs],
    spaces: [],
  });
  expect(accountsOfAgent(overview, "claude")).toMatchObject({
    accounts: [HOME_ACCOUNT],
    spaces: overview.spaces,
  });
});

it("names the accounts of a space once each, of the agents that have several", () => {
  const spaces = { personal: HOME_ACCOUNT.id, [NORTHWIND_ID]: WORK_ACCOUNT.id };
  const single = { ...overviewOf({ accounts: [HOME_ACCOUNT] }) };

  expect(accountsTextOf(null, null)).toBeNull();
  expect(
    accountsTextOf(withCodex(single, { accounts: [CODEX_HOME_ACCOUNT] }), null),
  ).toBeNull();
  expect(
    accountsTextOf(
      withCodex(overviewOf({ spaces }), {
        spaces: { [NORTHWIND_ID]: CODEX_WORK_ACCOUNT.id },
      }),
      NORTHWIND_ID,
    ),
  ).toBe("robin@acme.example.com · robin@codex.example.com");
  expect(
    accountsTextOf(
      withCodex(overviewOf({ spaces }), {
        spaces: { [NORTHWIND_ID]: CODEX_WORK_ACCOUNT.id },
        accounts: [
          CODEX_HOME_ACCOUNT,
          { ...CODEX_WORK_ACCOUNT, email: WORK_ACCOUNT.email },
        ],
      }),
      NORTHWIND_ID,
    ),
  ).toBe("robin@acme.example.com");
});
