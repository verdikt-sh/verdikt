import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FakeFileWatcherAdapter } from "@repo/core/modules/file-watcher/adapters/file-watcher/fake-file-watcher.adapter";
import {
  FILE_WATCHER_PORT,
  type FileWatcherPort,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
import { ParcelFileWatcherAdapter } from "@repo/core/modules/file-watcher/adapters/file-watcher/parcel-file-watcher.adapter";
import { FileWatcherService } from "@repo/core/modules/file-watcher/file-watcher.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

@Module({
  providers: [
    {
      provide: FILE_WATCHER_PORT,
      useFactory: (
        config: CoreConfigService,
        logging: LoggingService,
      ): FileWatcherPort =>
        config.getAdapterMode() === "fake"
          ? new FakeFileWatcherAdapter()
          : new ParcelFileWatcherAdapter(
              logging.child({ context: "file-watcher" }),
            ),
      inject: [CoreConfigService, LoggingService],
    },
    FileWatcherService,
  ],
  exports: [FileWatcherService],
})
export class CoreFileWatcherModule {}
