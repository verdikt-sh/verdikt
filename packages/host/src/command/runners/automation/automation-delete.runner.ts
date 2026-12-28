import { AutomationNames } from "@repo/host/command/automation-names";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";

export class AutomationDeleteRunner implements CommandRunner<"automation delete"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"automation delete">): Promise<CommandPlan> {
    const { id, name, flow, repo } = await new AutomationNames(at).find(
      words.automation,
    );
    return {
      kind: "do",
      calls: [
        planned("automation.remove", {
          input: { id },
          about: {
            title: name,
            id,
            detail: `Flow: ${flow.name}\nRepo: ${repo.name}`,
          },
        }),
      ],
    };
  }
}
