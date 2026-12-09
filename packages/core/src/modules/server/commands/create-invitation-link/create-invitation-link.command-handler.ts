import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { CreateInvitationLinkCommand } from "@repo/core/modules/server/commands/create-invitation-link/create-invitation-link.command";
import type { CreateInvitationLinkResponseDto } from "@repo/core/modules/server/commands/create-invitation-link/create-invitation-link.response.dto";
import { MemberService } from "@repo/core/modules/server/services/member/member.service";

@CommandHandler(CreateInvitationLinkCommand)
@Injectable()
export class CreateInvitationLinkCommandHandler implements ICommandHandler<CreateInvitationLinkCommand> {
  public constructor(private readonly members: MemberService) {}

  public execute({
    props,
  }: CreateInvitationLinkCommand): Promise<CreateInvitationLinkResponseDto> {
    return this.members.createInvitationLink(props.orgId);
  }
}
