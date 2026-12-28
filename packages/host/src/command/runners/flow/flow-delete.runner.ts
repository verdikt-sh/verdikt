import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { FlowNames } from "@repo/host/command/flow-names";

export class FlowDeleteRunner implements CommandRunner<"flow delete"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"flow delete">): Promise<CommandPlan> {
    const flow = await new FlowNames(at).find(words.flow);
    const deletion = await at.host.flow.deletion({ id: flow.id });
    if (deletion === null || deletion.files.length === 0) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_DELETABLE",
        message: `${quoted(flow.title)} has no file here to delete.`,
        help: `verdikt flow show ${shellWord(flow.said)}`,
      });
    }
    return {
      kind: "do",
      calls: [
        planned("flow.delete", {
          input: { id: flow.id, files: deletion.files },
          about: {
            title: flow.title,
            detail: `Files: ${deletion.files.map(({ path }) => path).join(", ")}`,
          },
        }),
      ],
    };
  }
}
