import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AcceptAccessLinkCommand } from "@repo/core/modules/server/commands/accept-access-link/accept-access-link.command";
import type { AcceptAccessLinkResponseDto } from "@repo/core/modules/server/commands/accept-access-link/accept-access-link.response.dto";
import { AccessLinkService } from "@repo/core/modules/server/services/access-link/access-link.service";

@CommandHandler(AcceptAccessLinkCommand)
@Injectable()
export class AcceptAccessLinkCommandHandler implements ICommandHandler<AcceptAccessLinkCommand> {
  public constructor(private readonly accessLinks: AccessLinkService) {}

  public execute({
    props,
  }: AcceptAccessLinkCommand): Promise<AcceptAccessLinkResponseDto> {
    return this.accessLinks.accept(props);
  }
}
