import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { objectNamed } from "@repo/host/command/object-names";
import {
  toolQuestionsNow,
  toolQuestionText,
  toolQuestionTitle,
} from "@repo/host/command/tool-question-text";
import type { ToolQuestionAnswered } from "@repo/sdk";

const HELP = "verdikt help tool answer";
const LIST = "verdikt tool questions";
const ANSWERS: ReadonlySet<string> = new Set(["yes", "no"]);

const REFUSED: Readonly<
  Partial<Record<ToolQuestionAnswered["outcome"], string>>
> = {
  changed: "The tool changed since the question. Read it again.",
  "not-saved": "The secret was not saved, so the tool still waits for it.",
  gone: "The question is gone: nobody waits for this answer any more.",
};

export class ToolAnswerRunner implements CommandRunner<"tool answer"> {
  public async plan({
    words,
    options: { keep },
    at,
  }: RunnerInput<"tool answer">): Promise<CommandPlan> {
    const said = words.answer.toLowerCase();
    if (!ANSWERS.has(said)) {
      throw mistyped("Answer yes or no.", HELP);
    }
    const isYes = said === "yes";
    const { question, id } = objectNamed(words.question, {
      kind: "question",
      list: LIST,
      objects: (await toolQuestionsNow(at)).map((one) => ({
        id: one.id,
        title: toolQuestionTitle(one),
        question: one,
      })),
    });
    const { ask } = question;
    if (keep && !(isYes && ask.kind === "trust" && ask.mayKeep)) {
      throw mistyped(
        "--keep goes with yes to a tool the agent of the task writes.",
        HELP,
      );
    }
    const isReviewed = isYes && ask.kind === "trust";
    if (isYes && ask.kind !== "secret") {
      at.say(`${toolQuestionText(question)}\n`);
    }
    return {
      kind: "do",
      calls: [
        planned("tool.answer", {
          input: {
            questionId: id,
            answer: isYes ? "yes" : "no",
            keepWhileEditing: keep,
            secret: null,
          },
          about: {
            title: question.name,
            id,
            ...(isReviewed ? { reviewedWith: HELP } : {}),
            ...(isYes && ask.kind === "secret"
              ? {
                  hidden: {
                    field: "secret",
                    label: `Value of ${ask.secret}`,
                    atLeast: (
                      await at.host.flowSecret.list({
                        from: { taskId: at.own.taskId },
                      })
                    ).shortest,
                  },
                }
              : {}),
          },
        }),
      ],
      after: (answers) => {
        const [answered] = answers.flatMap((answer) =>
          isAnswerOf("tool.answer", answer) ? [answer.output] : [],
        );
        const refused = REFUSED[answered?.outcome ?? "gone"];
        if (answered === undefined || refused !== undefined) {
          throw new CommandRefusal({
            code: "COMMAND.NOT_ANSWERED",
            message: refused ?? "Nothing was answered.",
            help: LIST,
          });
        }
        return Promise.resolve({
          data: answered,
          text: `Answered ${isYes ? "yes" : "no"}: ${toolQuestionTitle(question)}.`,
        });
      },
    };
  }
}
