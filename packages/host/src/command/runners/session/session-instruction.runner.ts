import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";

const KINDS = {
  "flow-step": "The step of a flow",
  "flow-change": "A conversation that changes a flow",
  "flow-new": "A conversation that writes a flow",
  "tool-change": "A conversation that changes a tool",
  "tool-new": "A conversation that writes a tool",
} as const;

const PLACES = {
  "system-prompt": "in its instruction",
  "first-message": "in its first message",
} as const;

export class SessionInstructionRunner implements CommandRunner<"session instruction"> {
  public async plan({
    options,
    at: { host },
  }: RunnerInput<"session instruction">): Promise<CommandPlan> {
    if (!options.additions) {
      const instruction = await host.session.agentInstruction();
      return show(instruction, instruction.text);
    }
    const read = await host.session.additions();
    return show(
      read,
      read.additions
        .flatMap(({ kind, parts }) =>
          parts.map(
            ({ place, text }) => `${KINDS[kind]}, ${PLACES[place]}:\n${text}`,
          ),
        )
        .join("\n\n"),
    );
  }
}
