import { accountTitle, AgentAccounts } from "@repo/host/command/agent-accounts";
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
    const [{ overview }, { connections }] = await Promise.all([
      new AgentAccounts(at).read(),
      at.host.server.get(),
    ]);
    const { accounts, spaces, sessions } = overview;
    const ids = accounts.map(({ id }) => id);
    const nameOf = (spaceId: string): string =>
      connections.find(({ orgId }) => orgId === spaceId)?.organisation.name ??
      (spaceId === "personal" ? "Personal" : shortIdOf(spaceId));
    const usedBy = (accountId: string | null): string =>
      spaces
        .filter((space) => space.accountId === accountId)
        .map(({ spaceId }) => nameOf(spaceId))
        .join(", ");
    const without = usedBy(null);
    return show(
      overview,
      [
        table(accounts, {
          none: "No agent account.",
          columns: [
            { head: "id", cell: ({ id }) => shortIdOf(id, ids) },
            { head: "account", cell: accountTitle },
            { head: "plan", cell: ({ plan }) => plan },
            { head: "state", cell: stateOf },
            { head: "terminal", cell: ({ own }) => own },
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
}
