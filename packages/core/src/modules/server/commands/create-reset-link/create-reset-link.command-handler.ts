import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { CreateResetLinkCommand } from "@repo/core/modules/server/commands/create-reset-link/create-reset-link.command";
import type { CreateResetLinkResponseDto } from "@repo/core/modules/server/commands/create-reset-link/create-reset-link.response.dto";
import { MemberService } from "@repo/core/modules/server/services/member/member.service";

@CommandHandler(CreateResetLinkCommand)
@Injectable()
export class CreateResetLinkCommandHandler implements ICommandHandler<CreateResetLinkCommand> {
  public constructor(private readonly members: MemberService) {}

  public execute({
    props,
  }: CreateResetLinkCommand): Promise<CreateResetLinkResponseDto> {
    return this.members.createResetLink(props);
  }
}
