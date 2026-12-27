import { actorKeyOf } from "@repo/host/command/actor";
import type {
  CommandOutput,
  CommandPlan,
  CommandRunner,
  RunnerInput,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { merged } from "@repo/host/command/command-watch";
import { shortIdOf } from "@repo/host/command/object-names";
import { toolQuestionsNow } from "@repo/host/command/tool-question-text";
import type { ToolQuestion } from "@repo/sdk";
import type { CommandQuestion } from "@repo/sdk/command-question";

interface Waiting {
  readonly questions: readonly CommandQuestion[];
  readonly toolQuestions: readonly ToolQuestion[];
}

function questionsText(questions: readonly CommandQuestion[]): string {
  const ids = questions.map(({ id }) => id);
  return table(questions, {
    none: "No question waits for an answer.",
    columns: [
      { head: "id", cell: ({ id }) => shortIdOf(id, ids) },
      { head: "who", cell: ({ asker }) => asker },
      {
        head: "wants to",
        cell: ({ action, subjects }) => `${action} ${subjects.join(", ")}`,
      },
      { head: "since", cell: ({ askedAt }) => askedAt },
    ],
  });
}

function toolsText(count: number): string {
  return `${String(count)} ${count === 1 ? "tool waits" : "tools wait"} for an answer: verdikt tool questions`;
}

function listed({ questions, toolQuestions }: Waiting): CommandOutput {
  const tools = toolQuestions.length;
  return {
    data: { questions, toolQuestions },
    text: [
      ...(questions.length === 0 && tools > 0
        ? []
        : [questionsText(questions)]),
      ...(tools === 0 ? [] : [toolsText(tools)]),
    ].join("\n"),
  };
}

async function* partsOf<Item>(
  source: AsyncIterable<Item>,
  partOf: (item: Item) => Partial<Waiting>,
): AsyncGenerator<Partial<Waiting>> {
  for await (const item of source) {
    yield partOf(item);
  }
}

export class QuestionListRunner implements CommandRunner<"question list"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"question list">): Promise<CommandPlan> {
    const { actor, host, signal } = at;
    const isPerson = actor.kind === "person";
    const mine = (questions: readonly CommandQuestion[]): CommandQuestion[] =>
      questions.filter(
        ({ owner }) => isPerson || actorKeyOf(owner) === actorKeyOf(actor),
      );
    const first: Waiting = {
      questions: [],
      toolQuestions: isPerson ? await toolQuestionsNow(at) : [],
    };
    const watched = await host.commandQuestion.watchOpen(undefined, { signal });
    if (!shared.watch) {
      for await (const { questions } of watched) {
        return {
          kind: "show",
          output: listed({ ...first, questions: mine(questions) }),
        };
      }
      return { kind: "show", output: listed(first) };
    }
    const sources = [
      partsOf(watched, ({ questions }) => ({ questions: mine(questions) })),
      ...(isPerson
        ? [
            partsOf(
              await host.tool.watchQuestions(undefined, { signal }),
              ({ questions }) => ({ toolQuestions: questions }),
            ),
          ]
        : []),
    ];
    async function* pieces(): AsyncGenerator<CommandOutput> {
      let waiting = first;
      let shown: string | null = null;
      for await (const part of merged(sources)) {
        waiting = { ...waiting, ...part };
        const seen = JSON.stringify(waiting);
        if (seen !== shown && waiting.questions !== first.questions) {
          shown = seen;
          yield listed(waiting);
        }
      }
    }
    return { kind: "watch", pieces: pieces() };
  }
}
