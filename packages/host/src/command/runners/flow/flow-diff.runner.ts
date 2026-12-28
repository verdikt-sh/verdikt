import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { FlowNames } from "@repo/host/command/flow-names";
import { comparisonText, flowGone } from "@repo/host/command/flow-text";

const NO_BASE =
  "Nothing to compare it with: there is no base branch on a remote, so this file is the one that plays.";

export class FlowDiffRunner implements CommandRunner<"flow diff"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"flow diff">): Promise<CommandPlan> {
    const flow = await new FlowNames(at).find(words.flow);
    const taskId =
      shared.task === null
        ? at.own.taskId
        : (await at.names.find("task", shared.task)).id;
    const changes = await at.host.flow.changes({ id: flow.id, taskId });
    if (changes === null) {
      throw flowGone();
    }
    const { base, baseRef, sinceRequest } = changes;
    const parts = [
      ...(base === null
        ? []
        : [
            `Against ${baseRef ?? "nothing, it is new"}: ${comparisonText(base)}`,
          ]),
      ...(sinceRequest === null
        ? []
        : [`Since the last request: ${comparisonText(sinceRequest)}`]),
    ];
    return show(changes, parts.length === 0 ? NO_BASE : parts.join("\n\n"));
  }
}
