import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import {
  FileWatcherService,
  type FolderFollower,
  type FollowedFolder,
} from "@repo/core/modules/file-watcher/file-watcher.service";
import { FlowFileNameVO } from "@repo/core/modules/flow/domain/flow-file-name/flow-file-name.vo";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

export interface FlowWatchTarget {
  folder: string;
  files: "flows" | "any" | readonly string[];
}

export type FlowFolderPlan = () => Promise<readonly FlowWatchTarget[]>;

function isFlowFile(name: string): boolean {
  return new FlowFileNameVO({ file: name }).extension() !== null;
}

function keepOf({ files }: FlowWatchTarget): (name: string) => boolean {
  if (files === "flows") {
    return isFlowFile;
  }
  return files === "any" ? () => true : (name) => files.includes(name);
}

function followedOf(target: FlowWatchTarget): FollowedFolder {
  const { folder, files } = target;
  return {
    key: JSON.stringify([folder, files]),
    folder,
    keep: keepOf(target),
  };
}

@Injectable()
export class FlowFolderWatchService implements OnModuleDestroy {
  private readonly listeners = new Set<() => void>();
  private readonly follower: FolderFollower;

  public constructor(files: FileWatcherService, logging: LoggingService) {
    this.follower = files.follower({
      onChanged: () => {
        this.tell();
      },
      tellsOpened: false,
      logger: logging.child({ context: "flow" }),
    });
  }

  public onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public follow(plan: FlowFolderPlan): Promise<void> {
    return this.follower.follow(async () => (await plan()).map(followedOf));
  }

  public async stop(): Promise<void> {
    await this.follower.stop();
  }

  public async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  private tell(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
