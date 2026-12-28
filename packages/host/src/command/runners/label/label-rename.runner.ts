import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { shellWord } from "@repo/host/command/command-text";
import { audienceAsked, audienceName } from "@repo/host/command/task-audience";
import { labelTyped } from "@repo/host/command/task-labels";
import { tasksSaid, usedLabelsIn } from "@repo/host/command/used-labels";
import { type Label, LABEL_SEPARATORS, labelText } from "@repo/sdk/label";

const HELP = "verdikt help label rename";

function renamedTo(word: string, from: Label): Label {
  return labelTyped(
    from.value !== null && !LABEL_SEPARATORS.test(word)
      ? `${from.key}=${word}`
      : word,
    HELP,
  );
}

export class LabelRenameRunner implements CommandRunner<"label rename"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"label rename">): Promise<CommandPlan> {
    const orgId = await audienceAsked(at, shared.organization);
    const used = await usedLabelsIn(at, orgId);
    const { label: from, tasks } = used.named(words.label);
    const to = renamedTo(words.to, from);
    const taken = used.find(labelText(to));
    const merges =
      taken !== null && labelText(taken.label) !== labelText(from)
        ? taken
        : null;
    const space = orgId === null ? "" : ` --organization ${orgId}`;
    return {
      kind: "do",
      calls: [
        planned("label.rename", {
          input: { orgId, from, to },
          about: {
            title: labelText(from),
            detail: [
              `To: ${labelText(to)}`,
              `On: ${tasksSaid(tasks)}, visible to ${await audienceName(at.host, orgId)}`,
              ...(merges === null
                ? []
                : [
                    `Merges with ${labelText(merges.label)}, on ${tasksSaid(merges.tasks)}`,
                  ]),
            ].join("\n"),
          },
        }),
      ],
      after: (answers) => {
        const [renamed] = answers.flatMap((answer) =>
          isAnswerOf("label.rename", answer) ? [answer.output] : [],
        );
        if (renamed === undefined) {
          return Promise.resolve(null);
        }
        const now = labelText(renamed.to);
        const said = `${labelText(from)} ${renamed.merged ? "merged with" : "is now"} ${now}, on ${tasksSaid(renamed.tasks)}.`;
        return Promise.resolve({
          data: renamed,
          text: renamed.merged
            ? said
            : `${said} Undo: verdikt label rename ${shellWord(now)} ${shellWord(labelText(from))}${space}`,
        });
      },
    };
  }
}
