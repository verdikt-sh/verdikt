import {
  accountTitle,
  AgentAccounts,
  type NamedAccount,
} from "@repo/host/command/agent-accounts";
import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import type { AgentAccount, SessionAccount } from "@repo/sdk/agent-account";

function stateOf({ state, signingIn }: AgentAccount): string {
  if (signingIn) {
    return "signing in";
  }
  return { "signed-in": "signed in", "signed-out": "signed out", unknown: "" }[
    state
  ];
}

function sessionLine(
  { sessionId, waiting, choice, nextAccountId }: SessionAccount,
  said: (accountId: string) => string,
): string[] {
  const session = shortIdOf(sessionId);
  if (choice !== null) {
    return [
      `Session ${session} runs on ${said(choice.fromAccountId)} and waits for a choice: verdikt account use ${said(choice.toAccountId)} --session ${session}`,
    ];
  }
  if (waiting === "signed-out") {
    return [
      `Session ${session} waits for its account: verdikt account sign-in ${nextAccountId === null ? "<account>" : said(nextAccountId)}`,
    ];
  }
  return waiting === null
    ? []
    : [
        `Session ${session} waits, its space has no account: verdikt account use <account> <space>`,
      ];
}

export class AccountListRunner implements CommandRunner<"account list"> {
  public async plan({ at }: RunnerInput<"account list">): Promise<CommandPlan> {
    const [{ overview, accounts: listed }, { connections }] = await Promise.all(
      [new AgentAccounts(at).read(), at.host.server.get()],
    );
    const { spaces, sessions } = overview;
    const accounts = await this.usable(at, listed);
    const ids = overview.accounts.map(({ id }) => id);
    const nameOf = (spaceId: string): string =>
      connections.find(({ orgId }) => orgId === spaceId)?.organisation.name ??
      (spaceId === "personal" ? "Personal" : shortIdOf(spaceId));
    const usedBy = (accountId: string): string =>
      spaces
        .filter((space) => space.accountId === accountId)
        .map(({ spaceId }) => nameOf(spaceId))
        .join(", ");
    const without = spaces
      .filter(({ accountId }) => accountId === null)
      .map(({ spaceId, provider }) => {
        const agent = listed.find(
          ({ account }) => account.provider === provider,
        )?.agent;
        return `${nameOf(spaceId)} (${agent ?? provider})`;
      })
      .join(", ");
    return show(
      overview,
      [
        table(accounts, {
          none: "No agent account.",
          columns: [
            { head: "id", cell: ({ id }) => shortIdOf(id, ids) },
            { head: "agent", cell: ({ agent }) => agent },
            { head: "account", cell: ({ account }) => accountTitle(account) },
            { head: "plan", cell: ({ account }) => account.plan },
            { head: "state", cell: ({ account }) => stateOf(account) },
            { head: "terminal", cell: ({ account }) => account.own },
            { head: "used by", cell: ({ id }) => usedBy(id) },
          ],
        }),
        ...(without === ""
          ? []
          : [`No account yet: ${without}. Next: verdikt help account use`]),
        ...sessions.flatMap((session) =>
          sessionLine(session, (id) => shortIdOf(id, ids)),
        ),
      ].join("\n"),
    );
  }

  private async usable(
    { host }: RunnerInput<"account list">["at"],
    accounts: readonly NamedAccount[],
  ): Promise<readonly NamedAccount[]> {
    const providers = [
      ...new Set(accounts.map(({ account }) => account.provider)),
    ];
    const missing = new Set(
      (
        await Promise.all(
          providers.map(async (agent) => {
            const { installation } = await host.agentProvider.find({ agent });
            return installation === null ? [agent] : [];
          }),
        )
      ).flat(),
    );
    return accounts.filter(
      ({ account }) => !account.own || !missing.has(account.provider),
    );
  }
}
