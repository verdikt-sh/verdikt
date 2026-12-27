import { join } from "node:path";

import { failureOf } from "@repo/host/command/command-failure";
import { doneText } from "@repo/host/command/command-output";
import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { FlowNames } from "@repo/host/command/flow-names";
import { type FlowPlace, flowPlace } from "@repo/host/command/flow-place";

interface NewFlow extends FlowPlace {
  readonly name: string;
}

export class FlowCreateRunner implements CommandRunner<"flow create"> {
  public async plan({
    words,
    options,
    line,
    at,
  }: RunnerInput<"flow create">): Promise<CommandPlan> {
    const input = { ...(await flowPlace(at, options)), name: words.name };
    return {
      kind: "do",
      calls: [
        planned("flow.createFile", { input, about: { title: words.name } }),
      ],
      failed: (error) => this.unopened(at, { input, error }),
      after: async (answers) => {
        const [created] = answers.flatMap((answer) =>
          isAnswerOf("flow.createFile", answer) ? [answer.output] : [],
        );
        if (created === undefined) {
          return null;
        }
        const said = await new FlowNames(at).saidOf(created.id);
        const named = planned("flow.createFile", {
          input,
          about: { title: words.name, id: said },
        });
        return {
          data: created,
          text: `${doneText(line.entry, [named])}\nIts file: ${created.opened.shown}`,
        };
      },
    };
  }

  private async unopened(
    at: RunnerPlace,
    { input, error }: { input: NewFlow; error: unknown },
  ): Promise<unknown> {
    const { code, message } = failureOf(error);
    if (!code.startsWith("OPEN_IN.")) {
      return error;
    }
    const [{ groups }, { repos }] = await Promise.all([
      at.host.flow.groups(),
      at.host.repo.list(),
    ]);
    const root = repos.find(({ id }) => id === input.repoId)?.root ?? null;
    const group = groups.find(
      ({ kind, repoPath }) =>
        kind === input.level && (root === null || repoPath === root),
    );
    const flow = group?.flows.find(({ name }) => name === input.name);
    if (group === undefined || flow === undefined) {
      return error;
    }
    const said = await new FlowNames(at).saidOf(flow.id);
    return new CommandRefusal({
      code,
      message: [
        `Created ${quoted(said)}. Undo: verdikt flow delete ${shellWord(said)}`,
        `Its file: ${join(group.path, `${flow.name}${flow.extension}`)}`,
        `Its editor did not open: ${message}`,
      ].join("\n"),
      help: "verdikt open list",
    });
  }
}
