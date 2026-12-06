import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import type {
  FileWatch,
  FileWatchSignal,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
import { FileWatcherService } from "@repo/core/modules/file-watcher/file-watcher.service";
import { FlowFileNameVO } from "@repo/core/modules/flow/domain/flow-file-name/flow-file-name.vo";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

export const ABSENT_FOLDER_RETRY_MS = 2000;

export type FlowFolderPlan = () => Promise<readonly string[]>;

function isFlowFile(name: string): boolean {
  return new FlowFileNameVO({ file: name }).extension() !== null;
}

@Injectable()
export class FlowFolderWatchService implements OnModuleDestroy {
  private stopping = false;
  private readonly watches = new Map<string, FileWatch>();
  private readonly absent = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private following: Promise<void> = Promise.resolve();
  private queued: Promise<void> | null = null;
  private plan: FlowFolderPlan = () => Promise.resolve([]);
  private retry: ReturnType<typeof setTimeout> | null = null;
  private readonly logger: LoggerPort;

  public constructor(
    private readonly files: FileWatcherService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public follow(plan: FlowFolderPlan): Promise<void> {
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

  public async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  private async watchPlanned(): Promise<void> {
    try {
      const planned = await this.plan();
      const wanted = new Set(this.stopping ? [] : planned);
      for (const [folder, watch] of this.watches) {
        if (!wanted.has(folder)) {
          this.watches.delete(folder);
          await watch.stop();
        }
      }
      for (const folder of this.absent) {
        if (!wanted.has(folder)) {
          this.absent.delete(folder);
        }
      }
      for (const folder of wanted) {
        if (!this.watches.has(folder)) {
          await this.watchFolder(folder);
        }
      }
    } catch (error) {
      this.logger.warn("the flow folders could not be watched", {
        err: error,
      });
    }
    this.retryLater();
  }

  private async watchAbsent(): Promise<void> {
    try {
      for (const folder of this.absent) {
        await this.watchFolder(folder);
      }
    } catch (error) {
      this.logger.warn("a missing flow folder could not be checked", {
        err: error,
      });
    }
    this.retryLater();
  }

  private async watchFolder(folder: string): Promise<void> {
    if (this.isStopping()) {
      return;
    }
    const watch = await this.files.watch({
      folder,
      keep: isFlowFile,
      onSignal: (signal) => {
        this.onFolder(folder, signal);
      },
    });
    if (watch === null) {
      this.absent.add(folder);
      return;
    }
    if (this.isStopping()) {
      await watch.stop();
      return;
    }
    this.watches.set(folder, watch);
    if (this.absent.delete(folder)) {
      this.tell();
    }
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

  private onFolder(folder: string, signal: FileWatchSignal): void {
    if (signal === "lost") {
      const watch = this.watches.get(folder);
      this.watches.delete(folder);
      watch?.stop().catch((error: unknown) => {
        this.logger.warn("a lost flow folder could not be let go", {
          err: error,
        });
      });
    }
    this.tell();
  }

  private tell(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
