import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { table, shellWord } from "@repo/host/command/command-text";
import { FlowNames } from "@repo/host/command/flow-names";
import { RepoHere } from "@repo/host/command/repo-here";
import type { SuggestAnswer } from "@repo/sdk";

function refused(message: string, help: string): CommandRefusal {
  return new CommandRefusal({ code: "COMMAND.NO_SUGGESTION", message, help });
}

export class FlowSuggestRunner implements CommandRunner<"flow suggest"> {
  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"flow suggest">): Promise<CommandPlan> {
    const names = new FlowNames(at);
    const flow = await names.find(words.flow, options.repo);
    const help = `verdikt flow show ${shellWord(flow.said)}`;
    const input = flow.entry.inputs.find(({ name }) => name === words.input);
    if (input === undefined) {
      throw mistyped(
        `The flow "${flow.title}" has no input "${words.input}".`,
        help,
      );
    }
    if (!input.suggests) {
      throw refused(`No script suggests values for "${input.name}".`, help);
    }
    const repo = await names.repoOf(flow, options.repo);
    const startRef = await new RepoHere(at).branch(repo, options.branch);
    return {
      kind: "do",
      calls: [
        planned("flow.suggest", {
          input: {
            repoId: repo.id,
            startRef,
            flow: flow.title,
            input: input.name,
            query: words.query ?? "",
          },
          about: { title: flow.title },
        }),
      ],
      after: (answers) => {
        const [answer] = answers.flatMap((one) =>
          isAnswerOf("flow.suggest", one) ? [one.output.answer] : [],
        );
        return Promise.resolve(
          this.told(answer ?? null, {
            trustWith: `verdikt flow trust ${shellWord(flow.said)} --repo ${repo.name}`,
            help,
          }),
        );
      },
    };
  }

  private told(
    answer: SuggestAnswer | null,
    { trustWith, help }: { trustWith: string; help: string },
  ): { data: unknown; text: string } {
    if (answer?.kind === "suggestions") {
      return {
        data: { suggestions: answer.suggestions },
        text: table(answer.suggestions, {
          none: "It suggests nothing.",
          columns: [
            { head: "value", cell: ({ value }) => value },
            { head: "label", cell: ({ label }) => label },
            { head: "url", cell: ({ url }) => url },
          ],
        }),
      };
    }
    throw answer?.kind === "untrusted"
      ? refused("The script that suggests is not trusted yet.", trustWith)
      : refused(
          answer === null
            ? "This flow cannot suggest from here."
            : `The script that suggests failed: ${answer.reason}.`,
          help,
        );
  }
}
