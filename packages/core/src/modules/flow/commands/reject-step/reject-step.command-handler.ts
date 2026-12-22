import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RejectStepCommand } from "@repo/core/modules/flow/commands/reject-step/reject-step.command";
import { IN_APP_ANSWERER } from "@repo/core/modules/flow/domain/flow/answerer.types";
import { FlowStepAnswerService } from "@repo/core/modules/flow/services/flow-step-answer/flow-step-answer.service";

@CommandHandler(RejectStepCommand)
@Injectable()
export class RejectStepCommandHandler implements ICommandHandler<RejectStepCommand> {
  public constructor(private readonly answers: FlowStepAnswerService) {}

  public execute(command: RejectStepCommand): Promise<boolean> {
    return this.answers.rejected({
      ...command.props,
      answerer: IN_APP_ANSWERER,
    });
  }
}
