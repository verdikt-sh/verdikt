import { Command } from "@nestjs/cqrs";
import type { FlowEdit } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";

export interface EditFlowProps {
  id: string;
  edit: FlowEdit;
}

export class EditFlowCommand extends Command<FlowDetailResponseDto> {
  public constructor(public readonly props: EditFlowProps) {
    super();
  }
}
