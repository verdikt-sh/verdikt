import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { defaultAgentAmong } from "@repo/sdk/default-agent";

export class AgentListRunner implements CommandRunner<"agent list"> {
  public async plan({
    at: { host },
  }: RunnerInput<"agent list">): Promise<CommandPlan> {
    const [{ agents: known }, { defaultAgent }] = await Promise.all([
      host.agentProvider.list(),
      host.preference.get(),
    ]);
    const looked = await Promise.all(
      known.map(async ({ id, shortLabel }) => {
        const { installation } = await host.agentProvider.find({ agent: id });
        return installation === null
          ? []
          : [{ id, agent: shortLabel, ...installation }];
      }),
    );
    const found = looked.flat();
    const byDefault = defaultAgentAmong(
      found.map(({ id }) => ({ id, isMissing: false })),
      defaultAgent,
    );
    const agents = found.map((agent) => ({
      ...agent,
      isDefault: agent.id === byDefault,
    }));
    return show(
      { agents },
      table(agents, {
        none: "No agent is installed on this device.",
        columns: [
          { head: "agent", cell: ({ agent }) => agent },
          {
            head: "default",
            cell: ({ isDefault }) => (isDefault ? "yes" : "no"),
          },
          { head: "version", cell: ({ version }) => version ?? "unknown" },
          { head: "path", cell: ({ path }) => path, whole: true },
        ],
      }),
    );
  }
}
