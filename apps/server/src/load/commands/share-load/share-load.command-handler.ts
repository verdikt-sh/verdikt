import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { ShareLoadCommand } from "~/load/commands/share-load/share-load.command";
import {
  LOAD_SHARING_REPOSITORY,
  type LoadSharingRepositoryPort,
} from "~/load/database/load-sharing.repository.port";

@CommandHandler(ShareLoadCommand)
@Injectable()
export class ShareLoadCommandHandler implements ICommandHandler<ShareLoadCommand> {
  public constructor(
    @Inject(LOAD_SHARING_REPOSITORY)
    private readonly sharing: LoadSharingRepositoryPort,
    private readonly clock: ClockService,
  ) {}

  public async execute({ props }: ShareLoadCommand): Promise<void> {
    await this.sharing.save({ ...props, updatedAt: this.clock.now() });
  }
}
