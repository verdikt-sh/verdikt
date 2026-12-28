import type { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import { questionShown } from "@repo/host/command/question-shown";
import type { CommandQuestions } from "@repo/sdk/command-question";

export interface WatchQuestionsOptions {
  readonly signal?: AbortSignal | undefined;
}

export class CommandQuestionFeed {
  public constructor(
    private readonly questions: Pick<CommandQuestionService, "watchOpen">,
  ) {}

  public async *watch({
    signal,
  }: WatchQuestionsOptions): AsyncGenerator<CommandQuestions> {
    for await (const { questions } of this.questions.watchOpen({ signal })) {
      yield {
        questions: questions.map(({ review, calls, ...question }) => ({
          ...question,
          shown: questionShown({ review, calls, details: question.details }),
        })),
      };
    }
  }
}
