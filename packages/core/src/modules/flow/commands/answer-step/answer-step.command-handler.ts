import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AnswerStepCommand } from "@repo/core/modules/flow/commands/answer-step/answer-step.command";
import { IN_APP_ANSWERER } from "@repo/core/modules/flow/domain/flow/answerer.types";
import { FlowStepAnswerService } from "@repo/core/modules/flow/services/flow-step-answer/flow-step-answer.service";

@CommandHandler(AnswerStepCommand)
@Injectable()
export class AnswerStepCommandHandler implements ICommandHandler<AnswerStepCommand> {
  public constructor(private readonly answers: FlowStepAnswerService) {}

  public execute(command: AnswerStepCommand): Promise<boolean> {
    return this.answers.answered({
      ...command.props,
      answerer: IN_APP_ANSWERER,
    });
  }
}
