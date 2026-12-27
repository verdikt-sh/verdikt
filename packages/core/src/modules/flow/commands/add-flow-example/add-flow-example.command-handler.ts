import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AddFlowExampleCommand } from "@repo/core/modules/flow/commands/add-flow-example/add-flow-example.command";
import type { AddFlowExampleResponseDto } from "@repo/core/modules/flow/commands/add-flow-example/add-flow-example.response.dto";
import { FlowExampleService } from "@repo/core/modules/flow/services/flow-example/flow-example.service";

@CommandHandler(AddFlowExampleCommand)
@Injectable()
export class AddFlowExampleCommandHandler implements ICommandHandler<AddFlowExampleCommand> {
  public constructor(private readonly examples: FlowExampleService) {}

  public execute({
    props,
  }: AddFlowExampleCommand): Promise<AddFlowExampleResponseDto> {
    return this.examples.add(props);
  }
}
