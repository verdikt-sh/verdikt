import type {
  CommandOutput,
  CommandPlan,
  CommandRunner,
  RunnerInput,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import {
  toolQuestionsNow,
  toolQuestionTitle,
} from "@repo/host/command/tool-question-text";
import type { ToolQuestion } from "@repo/sdk";

function listed(questions: readonly ToolQuestion[]): CommandOutput {
  const ids = questions.map(({ id }) => id);
  return {
    data: { questions },
    text: table(questions, {
      none: "No tool waits for an answer.",
      columns: [
        { head: "id", cell: ({ id }) => shortIdOf(id, ids) },
        { head: "question", cell: toolQuestionTitle },
        { head: "since", cell: ({ askedAt }) => askedAt },
      ],
    }),
  };
}

export class ToolQuestionsRunner implements CommandRunner<"tool questions"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"tool questions">): Promise<CommandPlan> {
    if (!shared.watch) {
      return { kind: "show", output: listed(await toolQuestionsNow(at)) };
    }
    const watched = await at.host.tool.watchQuestions(undefined, {
      signal: at.signal,
    });
    async function* pieces(): AsyncGenerator<CommandOutput> {
      for await (const { questions } of watched) {
        yield listed(questions);
      }
    }
    return { kind: "watch", pieces: pieces() };
  }
}
