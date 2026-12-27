import { followSignIn } from "@repo/host/command/account-sign-in";
import { LIST_ACCOUNTS } from "@repo/host/command/agent-accounts";
import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";

export class AccountAddRunner implements CommandRunner<"account add"> {
  public plan({ at }: RunnerInput<"account add">): Promise<CommandPlan> {
    return Promise.resolve({
      kind: "do",
      calls: [
        planned("agentAccount.add", {
          input: { provider: "claude" },
          about: { title: null },
        }),
      ],
      lookAgain: LIST_ACCOUNTS,
      after: (answers, { waits }) => {
        const [added] = answers.flatMap((answer) =>
          isAnswerOf("agentAccount.add", answer) ? [answer.output] : [],
        );
        return added === undefined
          ? Promise.resolve(null)
          : followSignIn(at, {
              account: { id: added.accountId, title: "the new account" },
              until: waits ? "end" : "link",
            });
      },
    });
  }
}
