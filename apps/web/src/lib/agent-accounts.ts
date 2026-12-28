import type {
  AgentAccount,
  AgentAccountOverview,
  SessionAccount,
} from "@repo/sdk/agent-account";

import { capitalized } from "~/lib/capitalized";
import type { Space } from "~/lib/in-space";
import { type MessageCode, messageOf } from "~/lib/messages";

export const PERSONAL_NAME = "Personal";

const PERSONAL_SPACE_ID = "personal";

export const NO_ACCOUNT_YET = "No account yet";

const OWN_NAME = "Your terminal's account";

export function spaceIdOf(space: Space): string {
  return space ?? PERSONAL_SPACE_ID;
}

export function accountsOfAgent(
  { accounts, spaces, ...overview }: AgentAccountOverview,
  agent: string,
): AgentAccountOverview {
  return {
    ...overview,
    accounts: accounts.filter(({ provider }) => provider === agent),
    spaces: spaces.filter(({ provider }) => provider === agent),
  };
}

export function listedAccounts({
  accounts,
}: AgentAccountOverview): AgentAccount[] {
  return accounts.filter(({ own, email }) => own || email !== null);
}

export function hasSeveralAccounts(
  overview: AgentAccountOverview | null,
): overview is AgentAccountOverview {
  return overview !== null && listedAccounts(overview).length > 1;
}

export function severalAccountsByAgent(
  overview: AgentAccountOverview | null,
): AgentAccountOverview[] {
  if (overview === null) {
    return [];
  }
  const agents = new Set(overview.accounts.map(({ provider }) => provider));
  return [...agents]
    .map((agent) => accountsOfAgent(overview, agent))
    .filter(hasSeveralAccounts);
}

export function accountById(
  { accounts }: AgentAccountOverview,
  accountId: string | null,
): AgentAccount | null {
  return accounts.find(({ id }) => id === accountId) ?? null;
}

export function accountOfSpace(
  overview: AgentAccountOverview,
  space: Space,
): AgentAccount | null {
  const spaceId = spaceIdOf(space);
  const bound = overview.spaces.find((one) => one.spaceId === spaceId);
  return accountById(overview, bound?.accountId ?? null);
}

export function hasAccountToChoose(
  overview: AgentAccountOverview | null,
  space: Space,
): overview is AgentAccountOverview {
  if (!hasSeveralAccounts(overview)) {
    return false;
  }
  const spaceId = spaceIdOf(space);
  return overview.spaces.some(
    (one) => one.spaceId === spaceId && one.accountId === null,
  );
}

export function accountOfSession(
  { sessions }: AgentAccountOverview,
  sessionId: string,
): SessionAccount | null {
  return sessions.find((one) => one.sessionId === sessionId) ?? null;
}

export function accountName({ email, own }: AgentAccount): string {
  return email ?? (own ? OWN_NAME : "New account");
}

export function planOf({ plan }: AgentAccount): string | null {
  return plan === null || plan === "" ? null : capitalized(plan);
}

export function runningOn(
  { sessions }: AgentAccountOverview,
  accountId: string,
): number {
  return sessions.filter(
    (one) => one.accountId === accountId && one.waiting === null,
  ).length;
}

export function signInFailureText({
  code,
  email,
}: {
  code: MessageCode;
  email: string | null;
}): string {
  const unnamed =
    code === "ACCOUNT.ALREADY_LISTED" ? "This account" : "another account";
  return messageOf(code, { email: email ?? unnamed }).text;
}

export function accountsTextOf(
  overview: AgentAccountOverview | null,
  space: Space,
): string | null {
  const names = severalAccountsByAgent(overview).map((ofAgent) => {
    const account = accountOfSpace(ofAgent, space);
    return account === null ? NO_ACCOUNT_YET : accountName(account);
  });
  return names.length === 0 ? null : [...new Set(names)].join(" · ");
}
