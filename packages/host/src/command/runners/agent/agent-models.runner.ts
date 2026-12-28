import { agentNamed } from "@repo/host/command/agent-names";
import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";

export class AgentModelsRunner implements CommandRunner<"agent models"> {
  public async plan({
    options: { agent, fresh },
    at: { host },
  }: RunnerInput<"agent models">): Promise<CommandPlan> {
    const { id } = await agentNamed(host, agent);
    const read = await host.agentProvider.models({ agent: id, fresh });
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
