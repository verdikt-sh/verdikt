import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClearCachesCommand } from "@repo/core/modules/device-storage/commands/clear-caches/clear-caches.command";
import type { ClearCachesResponseDto } from "@repo/core/modules/device-storage/commands/clear-caches/clear-caches.response.dto";
import { StorageRemovalService } from "@repo/core/modules/device-storage/services/storage-removal/storage-removal.service";

@CommandHandler(ClearCachesCommand)
@Injectable()
export class ClearCachesCommandHandler implements ICommandHandler<ClearCachesCommand> {
  public constructor(private readonly removals: StorageRemovalService) {}

  public execute(): Promise<ClearCachesResponseDto> {
    return this.removals.clearCaches();
  }
}
