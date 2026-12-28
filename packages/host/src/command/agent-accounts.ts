import type { RunnerPlace } from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import {
  type NamedObject,
  objectNamed,
  shortIdOf,
} from "@repo/host/command/object-names";
import type {
  AccountSignInChange,
  AgentAccount,
  AgentAccountOverview,
} from "@repo/sdk/agent-account";

export interface NamedAccount extends NamedObject {
  readonly account: AgentAccount;
  readonly agent: string;
}

export interface AccountsRead {
  readonly overview: AgentAccountOverview;
  readonly accounts: readonly NamedAccount[];
}

type SignInFailed = Extract<AccountSignInChange, { kind: "failed" }>;

export const LIST_ACCOUNTS = "verdikt account list";

const TERMINAL_ACCOUNT = "the account of the terminal";

const FAILURES: Readonly<
  Record<SignInFailed["reason"], (email: string) => string>
> = {
  exited: () => "The sign-in did not finish. Nothing was changed.",
  "timed-out": () => "Nobody signed in in time. Nothing was changed.",
  "not-signed-in": () => "The sign-in did not finish. Nothing was changed.",
  "already-listed": (email) => `The account ${email} is already in the list.`,
  "other-account": (email) =>
    `The browser signed in the account ${email}, which is another one.`,
};

export function accountTitle({ email }: Pick<AgentAccount, "email">): string {
  return email ?? TERMINAL_ACCOUNT;
}

function answeringTo(
  accounts: readonly AgentAccount[],
): ReadonlySet<AgentAccount> {
  const chosenAmong = accounts.filter(
    ({ provider }) =>
      accounts.filter((other) => other.provider === provider).length > 1,
  );
  return new Set(chosenAmong.length > 0 ? chosenAmong : accounts.slice(0, 1));
}

export class AgentAccounts {
  public constructor(private readonly at: RunnerPlace) {}

  public async read(): Promise<AccountsRead> {
    const [{ overview }, { agents }] = await Promise.all([
      this.at.host.agentAccount.overview({ readsSignIns: true }),
      this.at.host.agentProvider.list(),
    ]);
    const titles = overview.accounts.map(accountTitle);
    const labels = new Map(
      agents.map(({ id, shortLabel }) => [id, shortLabel]),
    );
    const answering = answeringTo(overview.accounts);
    return {
      overview,
      accounts: overview.accounts.map((account) => {
        const title = accountTitle(account);
        const agent = labels.get(account.provider) ?? account.provider;
        const isShared = titles.filter((one) => one === title).length > 1;
        return {
          id: account.id,
          title: isShared ? `${title} (${agent})` : title,
          also: answering.has(account)
            ? [title, ...(account.own ? ["own", "terminal"] : [])]
            : [],
          account,
          agent,
        };
      }),
    };
  }

  public async named(word: string): Promise<NamedAccount> {
    const { accounts } = await this.read();
    return objectNamed(word, {
      kind: "account",
      objects: accounts,
      list: LIST_ACCOUNTS,
    });
  }

  public async signingIn(word: string): Promise<NamedObject> {
    const { accounts, overview } = await this.read();
    return objectNamed<NamedObject>(word, {
      kind: "account",
      objects: [
        ...accounts,
        ...overview.adding.map(({ accountId }) => ({
          id: accountId,
          title: "the new account",
        })),
      ],
      list: LIST_ACCOUNTS,
    });
  }

  public async *signInOf(
    accountId: string,
  ): AsyncGenerator<AccountSignInChange> {
    yield* await this.at.host.agentAccount.watchSignIn(
      { accountId },
      { signal: this.at.signal },
    );
  }
}

export function signInFailed({
  reason,
  email,
}: Pick<SignInFailed, "reason" | "email">): CommandRefusal {
  return new CommandRefusal({
    code: "COMMAND.NOT_SIGNED_IN",
    message: FAILURES[reason](email ?? "of this sign-in"),
    help: LIST_ACCOUNTS,
  });
}

export function signedInText(
  id: string,
  { email, title }: { email: string | null; title: string },
): string {
  return `Signed in to ${quoted(email ?? title)} (${shortIdOf(id)}).`;
}
