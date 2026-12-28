import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import {
  refuseTooLarge,
  unsentChangeNamed,
} from "@repo/host/command/unsent-changes";

export class SyncDismissRunner implements CommandRunner<"sync dismiss"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"sync dismiss">): Promise<CommandPlan> {
    const change = await unsentChangeNamed(at, words.change);
    const { id, orgId, title, item } = change;
    if (item.retryable) {
      throw mistyped(
        "This change can still be sent, so it is not dismissed.",
        "verdikt sync retry",
      );
    }
    refuseTooLarge(change, "forget");
    return {
      kind: "do",
      calls: [
        planned("sync.dismissUnsent", {
          input: { orgId, id },
          about: { title },
        }),
      ],
    };
  }
}
