import { Module } from "@nestjs/common";
import { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import { AnswerCommandQuestionCommandHandler } from "@repo/core/modules/command-question/commands/answer-command-question/answer-command-question.command-handler";
import { QuestionWithdrawalService } from "@repo/core/modules/command-question/services/question-withdrawal/question-withdrawal.service";
import { ScriptAnswerService } from "@repo/core/modules/command-question/services/script-answer/script-answer.service";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";

@Module({
  imports: [CoreSessionModule],
  providers: [
    CommandQuestionService,
    QuestionWithdrawalService,
    ScriptAnswerService,
    AnswerCommandQuestionCommandHandler,
  ],
  exports: [CommandQuestionService],
})
export class CoreCommandQuestionModule {}
