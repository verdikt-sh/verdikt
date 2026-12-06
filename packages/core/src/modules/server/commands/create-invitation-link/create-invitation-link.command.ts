import { Command } from "@nestjs/cqrs";
import type { CreateInvitationLinkResponseDto } from "@repo/core/modules/server/commands/create-invitation-link/create-invitation-link.response.dto";

export interface CreateInvitationLinkProps {
  orgId: string;
}

export class CreateInvitationLinkCommand extends Command<CreateInvitationLinkResponseDto> {
  public constructor(public readonly props: CreateInvitationLinkProps) {
    super();
  }
}
