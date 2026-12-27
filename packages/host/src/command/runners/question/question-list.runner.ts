import { actorKeyOf } from "@repo/host/command/actor";
import type {
  CommandOutput,
  CommandPlan,
  CommandRunner,
  RunnerInput,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import type { CommandQuestion } from "@repo/sdk/command-question";

function listed(questions: readonly CommandQuestion[]): CommandOutput {
  const ids = questions.map(({ id }) => id);
  return {
    data: { questions },
    text: table(questions, {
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
    }),
  };
}

export class QuestionListRunner implements CommandRunner<"question list"> {
  public async plan({
    shared,
    at: { actor, host, signal },
  }: RunnerInput<"question list">): Promise<CommandPlan> {
    const mine = (questions: readonly CommandQuestion[]): CommandQuestion[] =>
      questions.filter(
        ({ owner }) =>
          actor.kind === "person" || actorKeyOf(owner) === actorKeyOf(actor),
      );
    const watched = await host.commandQuestion.watchOpen(undefined, { signal });
    async function* pieces(): AsyncGenerator<CommandOutput> {
      for await (const { questions } of watched) {
        yield listed(mine(questions));
      }
    }
    if (shared.watch) {
      return { kind: "watch", pieces: pieces() };
    }
    for await (const output of pieces()) {
      return { kind: "show", output };
    }
    return { kind: "show", output: listed([]) };
  }
}
