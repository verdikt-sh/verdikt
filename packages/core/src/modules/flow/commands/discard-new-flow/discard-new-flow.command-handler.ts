import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import type { DiscardLocalResponseDto } from "@repo/core/modules/flow/commands/discard-local/discard-local.response.dto";
import { DiscardNewFlowCommand } from "@repo/core/modules/flow/commands/discard-new-flow/discard-new-flow.command";
import { FlowNewService } from "@repo/core/modules/flow/services/flow-new/flow-new.service";

@CommandHandler(DiscardNewFlowCommand)
@Injectable()
export class DiscardNewFlowCommandHandler implements ICommandHandler<DiscardNewFlowCommand> {
  public constructor(private readonly newFlows: FlowNewService) {}

  public execute({
    props,
  }: DiscardNewFlowCommand): Promise<DiscardLocalResponseDto> {
    return this.newFlows.discard(props.id);
  }
}
