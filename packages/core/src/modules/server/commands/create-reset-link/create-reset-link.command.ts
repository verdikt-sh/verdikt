import { Command } from "@nestjs/cqrs";
import type { CreateResetLinkResponseDto } from "@repo/core/modules/server/commands/create-reset-link/create-reset-link.response.dto";

export interface CreateResetLinkProps {
  orgId: string;
  memberId: string;
}

export class CreateResetLinkCommand extends Command<CreateResetLinkResponseDto> {
  public constructor(public readonly props: CreateResetLinkProps) {
    super();
  }
}
