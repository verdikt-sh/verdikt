import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { audienceAsked } from "@repo/host/command/task-audience";
import { labelText } from "@repo/sdk/label";

export class LabelListRunner implements CommandRunner<"label list"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"label list">): Promise<CommandPlan> {
    const orgId = await audienceAsked(at, shared.organization);
    const used = await at.host.label.used({ orgId });
    return show(
      used,
      table(used.labels, {
        none: "No label yet. Add one: verdikt label set client=<name>",
        columns: [
          { head: "label", cell: ({ label }) => labelText(label), whole: true },
          { head: "tasks", cell: ({ tasks }) => tasks },
        ],
      }),
    );
  }
}
