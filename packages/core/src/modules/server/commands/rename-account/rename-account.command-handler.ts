import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RenameAccountCommand } from "@repo/core/modules/server/commands/rename-account/rename-account.command";
import { MemberService } from "@repo/core/modules/server/services/member/member.service";

@CommandHandler(RenameAccountCommand)
@Injectable()
export class RenameAccountCommandHandler implements ICommandHandler<RenameAccountCommand> {
  public constructor(private readonly members: MemberService) {}

  public async execute({ props }: RenameAccountCommand): Promise<void> {
    await this.members.rename(props.name);
  }
}
