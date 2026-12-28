import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";

export class AgentListRunner implements CommandRunner<"agent list"> {
  public async plan({
    at: { host },
  }: RunnerInput<"agent list">): Promise<CommandPlan> {
    const { agents: known } = await host.agentProvider.list();
    const looked = await Promise.all(
      known.map(async ({ id, shortLabel }) => {
        const { installation } = await host.agentProvider.find({ agent: id });
        return installation === null
          ? []
          : [{ id, agent: shortLabel, ...installation }];
      }),
    );
    const agents = looked.flat();
    return show(
      { agents },
      table(agents, {
        none: "No agent is installed on this device.",
        columns: [
          { head: "agent", cell: ({ agent }) => agent },
          { head: "version", cell: ({ version }) => version ?? "unknown" },
          { head: "path", cell: ({ path }) => path, whole: true },
        ],
      }),
    );
  }
}
