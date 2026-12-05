import { Inject, Injectable } from "@nestjs/common";
import {
  FILE_WATCHER_PORT,
  type FileWatch,
  type FileWatcherPort,
  type FileWatchInput,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";

@Injectable()
export class FileWatcherService {
  public constructor(
    @Inject(FILE_WATCHER_PORT) private readonly watcher: FileWatcherPort,
  ) {}

  public watch(input: FileWatchInput): Promise<FileWatch | null> {
    return this.watcher.watch(input);
  }
}
