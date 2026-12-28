import { AutomationNames } from "@repo/host/command/automation-names";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";

export class AutomationOffRunner implements CommandRunner<"automation off"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"automation off">): Promise<CommandPlan> {
    const { id, name } = await new AutomationNames(at).find(words.automation);
    return {
      kind: "do",
      calls: [
        planned("automation.turn", {
          input: { id, enabled: false },
          about: { title: name, id },
        }),
      ],
    };
  }
}
