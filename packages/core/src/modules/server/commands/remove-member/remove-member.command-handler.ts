import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RemoveMemberCommand } from "@repo/core/modules/server/commands/remove-member/remove-member.command";
import type { RemoveMemberResponseDto } from "@repo/core/modules/server/commands/remove-member/remove-member.response.dto";
import { MemberService } from "@repo/core/modules/server/services/member/member.service";

@CommandHandler(RemoveMemberCommand)
@Injectable()
export class RemoveMemberCommandHandler implements ICommandHandler<RemoveMemberCommand> {
  public constructor(private readonly members: MemberService) {}

  public execute({
    props,
  }: RemoveMemberCommand): Promise<RemoveMemberResponseDto> {
    return this.members.remove(props);
  }
}
