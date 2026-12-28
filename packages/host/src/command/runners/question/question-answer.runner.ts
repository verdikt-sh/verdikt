import { COMMAND_EXIT } from "@repo/host/command/command-exit";
import {
  type AskedQuestion,
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { shortIdOf } from "@repo/host/command/object-names";
import { questionText } from "@repo/host/command/question-text";

function mustBeRead({ shown, cannotUndo }: AskedQuestion): boolean {
  return (
    cannotUndo ||
    (shown !== null && (shown.kind !== "text" || shown.about !== "details"))
  );
}

const ANSWERS: ReadonlyMap<string, boolean> = new Map([
  ["yes", true],
  ["no", false],
]);

export class QuestionAnswerRunner implements CommandRunner<"question answer"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"question answer">): Promise<CommandPlan> {
    const allowed = ANSWERS.get(words.answer.toLowerCase());
    if (allowed === undefined) {
      throw mistyped("Answer yes or no.", "verdikt help question answer");
    }
    const { id, title } = await at.names.find("question", words.question);
    const asked = allowed ? await at.question(words.question, 0) : null;
    const hidden = asked?.hidden ?? null;
    const isReviewed = asked !== null && mustBeRead(asked);
    if (isReviewed) {
      at.say(`${await questionText(at.host, asked)}\n`);
    }
    return {
      kind: "do",
      calls: [
        planned("commandQuestion.answer", {
          input: { questionId: id, allowed },
          about: {
            title,
            id,
            ...(hidden === null
              ? {}
              : { hidden: { field: "hidden", ...hidden } }),
            ...(isReviewed
              ? { reviewedWith: `verdikt question show ${shortIdOf(id)}` }
              : {}),
          },
        }),
      ],
      after: (answers) => {
        const told = answers.flatMap((answer) =>
          isAnswerOf("commandQuestion.answer", answer) ? [answer.output] : [],
        )[0];
        return Promise.resolve(
          told === undefined
            ? null
            : {
                data: told,
                text: told.message ?? `Answered: ${told.outcome}.`,
                ...(told.outcome === "failed"
                  ? { exit: COMMAND_EXIT.refused }
                  : {}),
              },
        );
      },
    };
  }
}
