import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { TrustStepCommand } from "@repo/core/modules/flow/commands/trust-step/trust-step.command";
import { FlowStepTrustService } from "@repo/core/modules/flow/services/flow-step-trust/flow-step-trust.service";

@CommandHandler(TrustStepCommand)
@Injectable()
export class TrustStepCommandHandler implements ICommandHandler<TrustStepCommand> {
  public constructor(private readonly trust: FlowStepTrustService) {}

  public execute({ props }: TrustStepCommand): Promise<number> {
    return this.trust.trust(props.sessionId, props.questions);
  }
}
