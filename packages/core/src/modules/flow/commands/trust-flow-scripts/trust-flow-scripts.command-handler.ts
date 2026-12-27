import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { TrustFlowScriptsCommand } from "@repo/core/modules/flow/commands/trust-flow-scripts/trust-flow-scripts.command";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { FlowRunAgainService } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.service";

@CommandHandler(TrustFlowScriptsCommand)
@Injectable()
export class TrustFlowScriptsCommandHandler implements ICommandHandler<TrustFlowScriptsCommand> {
  public constructor(
    private readonly flows: FlowService,
    private readonly again: FlowRunAgainService,
  ) {}

  public async execute({
    props: { start, questions, tools, flowTrusts },
  }: TrustFlowScriptsCommand): Promise<number> {
    return this.flows.trust({
      ...(await this.again.startOf(start)),
      questions,
      tools,
      flowTrusts,
    });
  }
}
