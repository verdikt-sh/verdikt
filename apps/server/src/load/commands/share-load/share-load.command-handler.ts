import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { ShareLoadCommand } from "~/load/commands/share-load/share-load.command";
import { LoadSharingRepository } from "~/load/database/load-sharing.repository";

@CommandHandler(ShareLoadCommand)
@Injectable()
export class ShareLoadCommandHandler implements ICommandHandler<ShareLoadCommand> {
  public constructor(
    private readonly sharing: LoadSharingRepository,
    private readonly clock: ClockService,
  ) {}

  public async execute({ props }: ShareLoadCommand): Promise<void> {
    await this.sharing.save({ ...props, updatedAt: this.clock.now() });
  }
}
