import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { MeasureStorageCommand } from "@repo/core/modules/device-storage/commands/measure-storage/measure-storage.command";
import { StorageOverviewService } from "@repo/core/modules/device-storage/services/storage-overview/storage-overview.service";

@CommandHandler(MeasureStorageCommand)
@Injectable()
export class MeasureStorageCommandHandler implements ICommandHandler<MeasureStorageCommand> {
  public constructor(private readonly sizes: StorageOverviewService) {}

  public execute(): Promise<void> {
    this.sizes.measureAgain();
    return Promise.resolve();
  }
}
