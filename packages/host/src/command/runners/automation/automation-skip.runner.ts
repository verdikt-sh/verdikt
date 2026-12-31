import { AutomationNames } from "@repo/host/command/automation-names";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";

export class AutomationSkipRunner implements CommandRunner<"automation skip"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"automation skip">): Promise<CommandPlan> {
    const { automation, occurrence } = await new AutomationNames(at).waiting(
      words.automation,
    );
    return {
      kind: "do",
      calls: [
        planned("automation.skip", {
          input: { id: occurrence.id },
          about: {
            title: automation.name,
            id: automation.id,
            detail:
              occurrence.event === null
                ? null
                : `Event: ${occurrence.event.title}`,
          },
        }),
      ],
    };
  }
}
