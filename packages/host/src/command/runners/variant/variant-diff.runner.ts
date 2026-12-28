import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { VariantNames } from "@repo/host/command/variant-names";
import { variantDiffText, variantGone } from "@repo/host/command/variant-text";

export class VariantDiffRunner implements CommandRunner<"variant diff"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"variant diff">): Promise<CommandPlan> {
    const { task, dirs } = await new VariantNames(at).find(
      [words.variant],
      shared,
    );
    const diff = await at.host.variant.fileDiff({
      taskId: task.id,
      dir: dirs[0] ?? "",
      path: words.file,
    });
    if (diff === null) {
      throw variantGone(task.id);
    }
    return show(diff, variantDiffText(diff));
  }
}
