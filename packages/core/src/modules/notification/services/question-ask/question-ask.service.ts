import { Injectable } from "@nestjs/common";
import {
  CommandQuestionService,
  type OpenCommandQuestion,
} from "@repo/core/modules/command-question/command-question.service";
import type { ToldNotification } from "@repo/core/modules/notification/domain/notification/notification.types";
import { QuestionTextDomainService } from "@repo/core/modules/notification/domain/services/question-text/question-text.domain-service";
import { CONFIRM_CHOICES } from "@repo/core/modules/notification/services/notification-answer/notification-answer.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";

export type AskedQuestion = Pick<ToldNotification, "ask" | "detail">;

export interface AskedCommand extends AskedQuestion {
  closed: Promise<void>;
}

function isAnswerableAnywhere({
  review,
  hidden,
}: OpenCommandQuestion): boolean {
  return review === null && hidden === null;
}

@Injectable()
export class QuestionAskService {
  public constructor(
    private readonly tools: ToolService,
    private readonly commandQuestions: CommandQuestionService,
    private readonly texts: QuestionTextDomainService,
  ) {}

  public ofTool(questionId: string, request: string): AskedQuestion {
    const confirm = this.tools.confirmAsked(questionId);
    return confirm === null
      ? { ask: null, detail: request }
      : {
          ask: {
            kind: "tool-question",
            questionId,
            choices: [...CONFIRM_CHOICES],
          },
          detail: this.texts.ofTool(request, confirm),
        };
  }

  public ofCommand(questionId: string, request: string): AskedCommand | null {
    const found = this.commandQuestions.find(questionId);
    if (found?.isOpen !== true) {
      return null;
    }
    const { question, closed } = found;
    return {
      ask: isAnswerableAnywhere(question)
        ? {
            kind: "command-question",
            questionId,
            choices: [...CONFIRM_CHOICES],
          }
        : null,
      detail: this.texts.ofCommand(request, question),
      closed,
    };
  }
}
