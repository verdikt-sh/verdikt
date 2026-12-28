import type {
  AgentAccount,
  AgentAccountOverview,
  SessionAccount,
} from "@repo/sdk/agent-account";

import { NORTHWIND_ID } from "~/__tests__/server-state";

export function account(changes: Partial<AgentAccount> = {}): AgentAccount {
  return {
    id: "work",
    provider: "claude",
    own: false,
    email: "robin@acme.example.com",
    plan: "team",
    state: "signed-in",
    signingIn: false,
    ...changes,
  };
}

export const HOME_ACCOUNT = account({
  id: "own",
  own: true,
  email: "robin@example.com",
  plan: "max",
});

export const WORK_ACCOUNT = account();

export const CODEX_HOME_ACCOUNT = account({
  id: "own-codex",
  provider: "codex",
  own: true,
  email: "robin@home.example.com",
  plan: "plus",
});

export const CODEX_WORK_ACCOUNT = account({
  id: "codex-work",
  provider: "codex",
  email: "robin@codex.example.com",
  plan: "pro",
});

export function withCodex(
  overview: AgentAccountOverview,
  {
    spaces = {},
    accounts = [CODEX_HOME_ACCOUNT, CODEX_WORK_ACCOUNT],
  }: {
    spaces?: Record<string, string | null>;
    accounts?: AgentAccount[];
  },
): AgentAccountOverview {
  return {
    ...overview,
    accounts: [...overview.accounts, ...accounts],
    spaces: [
      ...overview.spaces,
      ...Object.entries(spaces).map(([spaceId, accountId]) => ({
        spaceId,
        provider: "codex",
        accountId,
      })),
    ],
  };
}

export function sessionAccount(
  changes: Partial<SessionAccount> = {},
): SessionAccount {
  return {
    sessionId: "session",
    accountId: null,
    nextAccountId: WORK_ACCOUNT.id,
    waiting: null,
    choice: null,
    ...changes,
  };
}

export function overviewOf({
  accounts = [HOME_ACCOUNT, WORK_ACCOUNT],
  spaces = { personal: HOME_ACCOUNT.id, [NORTHWIND_ID]: WORK_ACCOUNT.id },
  sessions = [],
}: {
  accounts?: AgentAccount[];
  spaces?: Record<string, string | null>;
  sessions?: SessionAccount[];
} = {}): AgentAccountOverview {
  return {
    accounts,
    adding: [],
    spaces: Object.entries(spaces).map(([spaceId, accountId]) => ({
      spaceId,
      provider: "claude",
      accountId,
    })),
    sessions,
  };
}
