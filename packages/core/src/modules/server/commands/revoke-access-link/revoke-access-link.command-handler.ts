import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RevokeAccessLinkCommand } from "@repo/core/modules/server/commands/revoke-access-link/revoke-access-link.command";
import { MemberService } from "@repo/core/modules/server/services/member/member.service";

@CommandHandler(RevokeAccessLinkCommand)
@Injectable()
export class RevokeAccessLinkCommandHandler implements ICommandHandler<RevokeAccessLinkCommand> {
  public constructor(private readonly members: MemberService) {}

  public async execute({ props }: RevokeAccessLinkCommand): Promise<void> {
    await this.members.revokeAccessLink(props);
  }
}
