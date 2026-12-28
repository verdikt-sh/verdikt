import {
  CommandCompletion,
  COMPLETION_SHELLS,
  isCompletionShell,
} from "@repo/host/command/command-completion";
import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  showVerbatim,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { COMMAND_TREE } from "@repo/host/command/command-tree";

export class CompletionRunner implements CommandRunner<"completion"> {
  private readonly completion = new CommandCompletion(COMMAND_TREE);

  public plan({
    words: { shell },
  }: RunnerInput<"completion">): Promise<CommandPlan> {
    if (!isCompletionShell(shell)) {
      return Promise.reject(
        mistyped(
          `Name one of these shells: ${COMPLETION_SHELLS.join(", ")}.`,
          "verdikt completion zsh",
        ),
      );
    }
    const script = this.completion.scriptOf(shell);
    return Promise.resolve(showVerbatim({ shell, script }, script));
  }
}
