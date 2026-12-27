import { AgentAccounts } from "@repo/host/command/agent-accounts";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";

const WHAT_ENDS =
  "Its sessions turn off, and each space that uses it chooses an account again before its next session. Conversations stay on this device.";

export class AccountRemoveRunner implements CommandRunner<"account remove"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"account remove">): Promise<CommandPlan> {
    const { id, title, account } = await new AgentAccounts(at).named(
      words.account,
    );
    if (account.own) {
      throw new CommandRefusal({
        code: "AGENT_ACCOUNT.OWN",
        message:
          "The terminal uses this account, so it is not removed from here.",
      });
    }
    return {
      kind: "do",
      calls: [
        planned("agentAccount.remove", {
          input: { accountId: id },
          about: { title, id, detail: WHAT_ENDS },
        }),
      ],
    };
  }
}
