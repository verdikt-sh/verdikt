import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { audienceAsked, audienceName } from "@repo/host/command/task-audience";
import { tasksSaid, usedLabelsIn } from "@repo/host/command/used-labels";
import { labelText } from "@repo/sdk/label";

export class LabelHideRunner implements CommandRunner<"label hide"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"label hide">): Promise<CommandPlan> {
    const orgId = await audienceAsked(at, shared.organization);
    const used = await usedLabelsIn(at, orgId);
    const { label, tasks } = used.named(words.label);
    return {
      kind: "do",
      calls: [
        planned("label.hide", {
          input: { orgId, label },
          about: {
            title: labelText(label),
            detail: `On: ${tasksSaid(tasks)}, visible to ${await audienceName(at.host, orgId)}`,
          },
        }),
      ],
      after: (answers) => {
        const [hidden] = answers.flatMap((answer) =>
          isAnswerOf("label.hide", answer) ? [answer.output] : [],
        );
        return Promise.resolve(
          hidden === undefined
            ? null
            : {
                data: hidden,
                text: `Removed ${labelText(label)} from ${tasksSaid(hidden.tasks)}.`,
              },
        );
      },
    };
  }
}
