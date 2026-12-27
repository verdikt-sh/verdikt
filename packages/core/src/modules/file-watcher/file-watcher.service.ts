import { Inject, Injectable } from "@nestjs/common";
import {
  FILE_WATCHER_PORT,
  type FileWatch,
  type FileWatcherPort,
  type FileWatchInput,
  type FileWatchSignal,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";

export const ABSENT_FOLDER_RETRY_MS = 2000;

export interface FollowedFolder extends Omit<FileWatchInput, "onSignal"> {
  key: string;
}

export type FolderPlan = () => Promise<readonly FollowedFolder[]>;

export interface FollowInput {
  onChanged: () => void;
  tellsOpened: boolean;
  logger: Pick<LoggerPort, "warn">;
}

export class FolderFollower {
  private stopping = false;
  private readonly watches = new Map<string, FileWatch>();
  private readonly absent = new Map<string, FollowedFolder>();
  private following: Promise<void> = Promise.resolve();
  private queued: Promise<void> | null = null;
  private plan: FolderPlan = () => Promise.resolve([]);
  private retry: ReturnType<typeof setTimeout> | null = null;

  public constructor(
    private readonly files: FileWatcherPort,
    private readonly input: FollowInput,
  ) {}

  public follow(plan: FolderPlan): Promise<void> {
    this.plan = plan;
    if (this.queued === null) {
      this.queued = this.following.then(() => {
        this.queued = null;
        return this.watchPlanned();
      });
      this.following = this.queued;
    }
    return this.queued;
  }

  public async stop(): Promise<void> {
    this.stopping = true;
    this.absent.clear();
    this.retryLater();
    const watches = [...this.watches.values()];
    this.watches.clear();
    await Promise.all(watches.map((watch) => watch.stop()));
  }

  private async watchPlanned(): Promise<void> {
    let isNews = false;
    try {
      const planned = await this.plan();
      const wanted = new Map(
        (this.stopping ? [] : planned).map((target) => [target.key, target]),
      );
      for (const [key, watch] of this.watches) {
        if (!wanted.has(key)) {
          this.watches.delete(key);
          await watch.stop();
        }
      }
      for (const key of this.absent.keys()) {
        if (!wanted.has(key)) {
          this.absent.delete(key);
        }
      }
      for (const [key, target] of wanted) {
        if (!this.watches.has(key)) {
          isNews = (await this.watchFolder(target)) || isNews;
        }
      }
    } catch (error) {
      this.input.logger.warn("the planned folders could not be watched", {
        err: error,
      });
    }
    this.tell(isNews);
  }

  private async watchAbsent(): Promise<void> {
    let isNews = false;
    try {
      for (const target of this.absent.values()) {
        isNews = (await this.watchFolder(target)) || isNews;
      }
    } catch (error) {
      this.input.logger.warn("a missing folder could not be checked", {
        err: error,
      });
    }
    this.tell(isNews);
  }

  private tell(isNews: boolean): void {
    this.retryLater();
    if (isNews && !this.stopping) {
      this.input.onChanged();
    }
  }

  private async watchFolder({
    key,
    ...target
  }: FollowedFolder): Promise<boolean> {
    if (this.isStopping()) {
      return false;
    }
    const watch = await this.files.watch({
      ...target,
      onSignal: (signal) => {
        this.onFolder(key, signal);
      },
    });
    if (watch === null) {
      this.absent.set(key, { key, ...target });
      return false;
    }
    if (this.isStopping()) {
      await watch.stop();
      return false;
    }
    this.watches.set(key, watch);
    return this.absent.delete(key) || this.input.tellsOpened;
  }

  private retryLater(): void {
    if (this.stopping || this.absent.size === 0) {
      if (this.retry !== null) {
        clearTimeout(this.retry);
        this.retry = null;
      }
      return;
    }
    this.retry ??= setTimeout(() => {
      this.retry = null;
      this.following = this.following.then(() => this.watchAbsent());
    }, ABSENT_FOLDER_RETRY_MS);
    this.retry.unref();
  }

  private isStopping(): boolean {
    return this.stopping;
  }

  private onFolder(key: string, signal: FileWatchSignal): void {
    if (signal === "lost") {
      const watch = this.watches.get(key);
      this.watches.delete(key);
      watch?.stop().catch((error: unknown) => {
        this.input.logger.warn("a lost folder could not be let go", {
          err: error,
        });
      });
    }
    this.input.onChanged();
  }
}

@Injectable()
export class FileWatcherService {
  public constructor(
    @Inject(FILE_WATCHER_PORT) private readonly watcher: FileWatcherPort,
  ) {}

  public watch(input: FileWatchInput): Promise<FileWatch | null> {
    return this.watcher.watch(input);
  }

  public follower(input: FollowInput): FolderFollower {
    return new FolderFollower(this.watcher, input);
  }
}
