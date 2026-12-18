import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { TrustFlowScriptsCommand } from "@repo/core/modules/flow/commands/trust-flow-scripts/trust-flow-scripts.command";
import { FlowService } from "@repo/core/modules/flow/flow.service";

@CommandHandler(TrustFlowScriptsCommand)
@Injectable()
export class TrustFlowScriptsCommandHandler implements ICommandHandler<TrustFlowScriptsCommand> {
  public constructor(private readonly flows: FlowService) {}

  public execute(command: TrustFlowScriptsCommand): Promise<number> {
    return this.flows.trust(command.props);
  }
}
