import { COMMAND_EXIT } from "@repo/host/command/command-exit";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";

export class OrganizationCheckRunner implements CommandRunner<"organization check"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"organization check">): Promise<CommandPlan> {
    const { id, title } = await at.names.organization(words.organization);
    return {
      kind: "do",
      calls: [
        planned("server.check", { input: { orgId: id }, about: { title, id } }),
      ],
      after: async () => {
        const { connections } = await at.host.server.get();
        const found = connections.find(({ orgId }) => orgId === id) ?? null;
        const isReached = found?.link === "reachable";
        return {
          data: found,
          text: isReached
            ? `The server of ${quoted(title)} answers.`
            : `The server of ${quoted(title)} does not answer.`,
          exit: isReached ? COMMAND_EXIT.done : COMMAND_EXIT.refused,
        };
      },
    };
  }
}
