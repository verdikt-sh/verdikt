import type { RunnersOf } from "@repo/host/command/command-plan";
import { QuestionAnswerRunner } from "@repo/host/command/runners/question/question-answer.runner";
import { QuestionListRunner } from "@repo/host/command/runners/question/question-list.runner";
import { QuestionShowRunner } from "@repo/host/command/runners/question/question-show.runner";

export const questionRunners: RunnersOf<"question"> = {
  "question list": new QuestionListRunner(),
  "question answer": new QuestionAnswerRunner(),
  "question show": new QuestionShowRunner(),
};
