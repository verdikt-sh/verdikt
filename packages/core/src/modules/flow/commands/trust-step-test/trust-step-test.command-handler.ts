import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { TrustStepTestCommand } from "@repo/core/modules/flow/commands/trust-step-test/trust-step-test.command";
import { FlowService } from "@repo/core/modules/flow/flow.service";

@CommandHandler(TrustStepTestCommand)
@Injectable()
export class TrustStepTestCommandHandler implements ICommandHandler<TrustStepTestCommand> {
  public constructor(private readonly flows: FlowService) {}

  public execute(command: TrustStepTestCommand): Promise<number> {
    return this.flows.trustStepTest(command.props);
  }
}
