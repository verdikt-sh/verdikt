import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ResetMemberPasswordCommand } from "@repo/core/modules/server/commands/reset-member-password/reset-member-password.command";
import type { ResetMemberPasswordResponseDto } from "@repo/core/modules/server/commands/reset-member-password/reset-member-password.response.dto";
import { MemberService } from "@repo/core/modules/server/services/member/member.service";

@CommandHandler(ResetMemberPasswordCommand)
@Injectable()
export class ResetMemberPasswordCommandHandler implements ICommandHandler<ResetMemberPasswordCommand> {
  public constructor(private readonly members: MemberService) {}

  public execute({
    props,
  }: ResetMemberPasswordCommand): Promise<ResetMemberPasswordResponseDto> {
    return this.members.resetPassword(props);
  }
}
