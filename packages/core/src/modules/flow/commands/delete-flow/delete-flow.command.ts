import { Command } from "@nestjs/cqrs";
import type { DeleteFlowResponseDto } from "@repo/core/modules/flow/commands/delete-flow/delete-flow.response.dto";
import type { FlowDeletion } from "@repo/core/modules/flow/services/flow-deletion/flow-deletion.service";

export type DeleteFlowProps = FlowDeletion;

export class DeleteFlowCommand extends Command<DeleteFlowResponseDto> {
  public constructor(public readonly props: DeleteFlowProps) {
    super();
  }
}
