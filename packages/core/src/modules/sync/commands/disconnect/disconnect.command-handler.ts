import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { SyncLeaveService } from "@repo/core/modules/sync/services/sync-leave/sync-leave.service";

@CommandHandler(DisconnectCommand)
@Injectable()
export class DisconnectCommandHandler implements ICommandHandler<DisconnectCommand> {
  public constructor(private readonly leave: SyncLeaveService) {}

  public execute({ props }: DisconnectCommand): Promise<void> {
    const { orgId, leavesBehind } = props;
    return this.leave.disconnect(orgId, { leavesBehind });
  }
}
