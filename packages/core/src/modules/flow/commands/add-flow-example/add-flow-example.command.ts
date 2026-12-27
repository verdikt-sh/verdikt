import { Command } from "@nestjs/cqrs";
import type { AddFlowExampleResponseDto } from "@repo/core/modules/flow/commands/add-flow-example/add-flow-example.response.dto";

export interface AddFlowExampleProps {
  repoId: string;
  name: string;
}

export class AddFlowExampleCommand extends Command<AddFlowExampleResponseDto> {
  public constructor(public readonly props: AddFlowExampleProps) {
    super();
  }
}
