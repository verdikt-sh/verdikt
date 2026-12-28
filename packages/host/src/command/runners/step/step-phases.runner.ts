import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { RunNames } from "@repo/host/command/run-names";

export class StepPhasesRunner implements CommandRunner<"step phases"> {
  public async plan({
    words,
    options,
    shared,
    at,
  }: RunnerInput<"step phases">): Promise<CommandPlan> {
    const { runId, seq } = await new RunNames(at).step(words.step, {
      shared,
      round: options.round,
    });
    const read = await at.host.flow.workflowPhases({ runId, seq });
    return show(
      read,
      table(read.phases, {
        none: "This step plays no workflow, or it has not begun one.",
        columns: [
          { head: "phase", cell: ({ title }) => title },
          { head: "state", cell: ({ status }) => status },
          {
            head: "agents",
            cell: ({ agents }) =>
              agents
                .map(({ label, status }) => `${label} ${status}`)
                .join(", "),
          },
        ],
      }),
    );
  }
}
