import {
  momentText,
  scheduleProblemText,
} from "@repo/host/command/automation-text";
import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";

export class AutomationPreviewRunner implements CommandRunner<"automation preview"> {
  public async plan({
    words: { cron },
    at,
  }: RunnerInput<"automation preview">): Promise<CommandPlan> {
    const preview = await at.host.automation.preview({ cron });
    if (preview.problem !== null) {
      throw mistyped(
        scheduleProblemText(preview.problem),
        "verdikt help automation preview",
      );
    }
    return show(
      preview,
      [
        "It would run next:",
        ...preview.next.map((next) => `  ${momentText(next)}`),
      ].join("\n"),
    );
  }
}
