import { Injectable } from "@nestjs/common";
import { CommandHandler, EventBus, type ICommandHandler } from "@nestjs/cqrs";

import { AccountsService } from "~/accounts/accounts.service";
import { RenameMemberCommand } from "~/accounts/commands/rename-member/rename-member.command";
import type { RenameMemberResponseDto } from "~/accounts/commands/rename-member/rename-member.response.dto";
import { MemberRenamedEvent } from "~/accounts/domain/member/member-renamed.event";
import { MemberResponseMapper } from "~/accounts/dto/member.response.dto";
import { MembersService } from "~/accounts/members.service";

@CommandHandler(RenameMemberCommand)
@Injectable()
export class RenameMemberCommandHandler implements ICommandHandler<RenameMemberCommand> {
  readonly #members = new MemberResponseMapper();

  public constructor(
    private readonly accounts: AccountsService,
    private readonly members: MembersService,
    private readonly events: EventBus,
  ) {}

  public async execute({
    props,
  }: RenameMemberCommand): Promise<RenameMemberResponseDto> {
    const renamed = await this.members.rename(props);
    if (renamed.changed) {
      this.events.publish(
        new MemberRenamedEvent(
          this.accounts.organizationId(),
          renamed.member.id,
        ),
      );
    }
    return this.#members.toResponse(renamed.member);
  }
}
