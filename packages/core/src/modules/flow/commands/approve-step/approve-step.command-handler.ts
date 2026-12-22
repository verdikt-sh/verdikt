import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ApproveStepCommand } from "@repo/core/modules/flow/commands/approve-step/approve-step.command";
import { IN_APP_ANSWERER } from "@repo/core/modules/flow/domain/flow/answerer.types";
import { type StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowStepAnswerService } from "@repo/core/modules/flow/services/flow-step-answer/flow-step-answer.service";

@CommandHandler(ApproveStepCommand)
@Injectable()
export class ApproveStepCommandHandler implements ICommandHandler<ApproveStepCommand> {
  public constructor(private readonly answers: FlowStepAnswerService) {}

  public execute(command: ApproveStepCommand): Promise<StepTarget | null> {
    return this.answers.approved({
      ...command.props,
      answerer: IN_APP_ANSWERER,
    });
  }
}
