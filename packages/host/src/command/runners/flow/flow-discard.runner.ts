import { doneText } from "@repo/host/command/command-output";
import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { FlowNames } from "@repo/host/command/flow-names";
import { flowGone } from "@repo/host/command/flow-text";

export class FlowDiscardRunner implements CommandRunner<"flow discard"> {
  public async plan({
    words,
    line,
    at,
  }: RunnerInput<"flow discard">): Promise<CommandPlan> {
    const flow = await new FlowNames(at).find(words.flow);
    const read = await at.host.flow.get({
      id: flow.id,
      from: "local",
      startRef: null,
      taskId: null,
    });
    if (read === null) {
      throw flowGone();
    }
    const files = (read.localChanges?.files ?? [])
      .filter(({ discarded }) => discarded)
      .map(({ path, change, digest }) => ({ path, change, digest }));
    if (files.length === 0) {
      throw new CommandRefusal({
        code: "COMMAND.NOTHING_TO_DISCARD",
        message: `${quoted(flow.title)} has no local change to throw away.`,
        help:
          read.deletable && read.source === null
            ? `verdikt flow delete ${shellWord(flow.said)}`
            : `verdikt flow show ${shellWord(flow.said)}`,
      });
    }
    const calls = [
      planned("flow.discardLocal", {
        input: { id: flow.id, files },
        about: {
          title: flow.title,
          detail: `Files: ${files.map(({ path }) => path).join(", ")}`,
        },
      }),
    ];
    return {
      kind: "do",
      calls,
      after: (answers) => {
        const [discarded] = answers.flatMap((answer) =>
          isAnswerOf("flow.discardLocal", answer) ? [answer.output] : [],
        );
        const kept = discarded?.kept ?? 0;
        return Promise.resolve({
          data: discarded ?? null,
          text: [
            doneText(line.entry, calls),
            ...(kept === 0
              ? []
              : [`${String(kept)} files changed meanwhile were kept.`]),
          ].join("\n"),
        });
      },
    };
  }
}
