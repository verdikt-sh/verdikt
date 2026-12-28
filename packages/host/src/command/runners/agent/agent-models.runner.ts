import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";

export class AgentModelsRunner implements CommandRunner<"agent models"> {
  public async plan({
    options: { fresh },
    at: { host },
  }: RunnerInput<"agent models">): Promise<CommandPlan> {
    const read = await host.claudeCode.models({ fresh });
    return show(
      read,
      table(
        read.models.filter(({ disabled }) => !disabled),
        {
          none: "No model is known.",
          columns: [
            { head: "model", cell: ({ value }) => value },
            { head: "name", cell: ({ displayName }) => displayName },
            { head: "for", cell: ({ description }) => description },
            {
              head: "fast mode",
              cell: ({ supportsFastMode }) => supportsFastMode,
            },
            { head: "default", cell: ({ isDefault }) => isDefault },
          ],
        },
      ),
    );
  }
}
