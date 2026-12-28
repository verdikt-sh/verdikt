import { followSignIn } from "@repo/host/command/account-sign-in";
import {
  AgentAccounts,
  LIST_ACCOUNTS,
} from "@repo/host/command/agent-accounts";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";

export class AccountSignInRunner implements CommandRunner<"account sign-in"> {
  public async plan({
    words,
    options: { code, cancel },
    at,
  }: RunnerInput<"account sign-in">): Promise<CommandPlan> {
    if (cancel && code !== null) {
      throw mistyped(
        "Give the code or give up, not both.",
        "verdikt help account sign-in",
      );
    }
    const accounts = new AgentAccounts(at);
    if (cancel) {
      const { id, title } = await accounts.signingIn(words.account);
      return {
        kind: "do",
        calls: [
          planned("agentAccount.cancelSignIn", {
            input: { accountId: id },
            about: { title, id },
          }),
        ],
        after: () =>
          Promise.resolve({
            data: { accountId: id },
            text: "No sign-in runs for this account any more.",
          }),
      };
    }
    if (code !== null) {
      const account = await accounts.signingIn(words.account);
      const { id, title } = account;
      return {
        kind: "do",
        calls: [
          planned("agentAccount.enterCode", {
            input: { accountId: id, code },
            about: { title, id },
          }),
        ],
        lookAgain: LIST_ACCOUNTS,
        after: () => followSignIn(at, { account, until: "end", isTold: true }),
      };
    }
    const account = await accounts.named(words.account);
    return {
      kind: "do",
      calls: [
        planned("agentAccount.signIn", {
          input: { accountId: account.id },
          about: { title: account.title, id: account.id },
        }),
      ],
      lookAgain: LIST_ACCOUNTS,
      after: (_, { waits }) =>
        followSignIn(at, {
          account: { id: account.id, title: quoted(account.title) },
          until: waits ? "end" : "link",
        }),
    };
  }
}
