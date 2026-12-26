import {
  Injectable,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { VersionedStream } from "@repo/core/libs/async/versioned-stream";
import type { ListDocumentsResponseDto } from "@repo/core/modules/document/queries/list-documents/list-documents.response.dto";
import { DocumentListService } from "@repo/core/modules/document/services/document-list/document-list.service";
import {
  type TaskFolderSignalHandler,
  TaskFolderSignalService,
} from "@repo/core/modules/document/services/task-folder-signal/task-folder-signal.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type FileWatch,
  type FileWatchSignal,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export interface WatchDocumentListInput {
  taskId: string;
  after: number;
}

export interface WatchDocumentsOptions {
  signal?: AbortSignal | undefined;
}

export interface DocumentListChangeResponseDto extends ListDocumentsResponseDto {
  next: number;
}

interface Watched {
  taskId: string;
  viewers: number;
  closed: boolean;
  turns: number;
  watch: FileWatch | null;
  arming: Arming | null;
  list: VersionedStream<ListDocumentsResponseDto>;
  reads: CoalescedRun;
}

interface Arming {
  turns: number;
  done: Promise<void>;
}

interface Subscription {
  watch: FileWatch | null;
  lost: boolean;
}

function sameDocuments(
  shown: ListDocumentsResponseDto,
  list: ListDocumentsResponseDto,
): boolean {
  return JSON.stringify(shown) === JSON.stringify(list);
}

@Injectable()
export class DocumentWatchService
  implements TaskFolderSignalHandler, OnModuleInit, OnApplicationShutdown
{
  private readonly watched = new Map<string, Watched>();
  private readonly lines = new Map<string, Promise<void>>();
  private readonly logger: LoggerPort;

  public constructor(
    private readonly documents: DocumentListService,
    private readonly worktrees: WorktreeService,
    private readonly signals: TaskFolderSignalService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "document" });
  }

  public async *watchList(
    { taskId, after }: WatchDocumentListInput,
    { signal }: WatchDocumentsOptions,
  ): AsyncGenerator<DocumentListChangeResponseDto> {
    const watched = this.view(taskId);
    try {
      for await (const change of watched.list.changes({ after, signal })) {
        yield {
          documents: change.value.documents,
          variantDocuments: change.value.variantDocuments,
          next: change.next,
        };
      }
    } finally {
      await this.leave(watched);
    }
  }

  public onModuleInit(): void {
    this.signals.handle(this);
  }

  public watchedTaskIds(): string[] {
    return [...this.watched.keys()];
  }

  public rescan(taskId: string): Promise<void> {
    const watched = this.watched.get(taskId) ?? null;
    if (watched === null) {
      return Promise.resolve();
    }
    return this.armAndRead(watched);
  }

  public async turnOff(taskId: string): Promise<void> {
    const watched = this.watched.get(taskId) ?? null;
    if (watched === null) {
      return;
    }
    watched.turns += 1;
    watched.reads = this.readsOf(watched);
    await this.drop(watched);
  }

  public async onApplicationShutdown(): Promise<void> {
    const all = [...this.watched.values()];
    this.watched.clear();
    for (const watched of all) {
      watched.closed = true;
    }
    await Promise.allSettled(all.map((watched) => this.armed(watched)));
    await Promise.all(all.map((watched) => this.drop(watched)));
  }

  private view(taskId: string): Watched {
    const watched = this.watched.get(taskId) ?? this.unwatched(taskId);
    this.watched.set(taskId, watched);
    watched.viewers += 1;
    this.signals.runBehind(() =>
      this.signals.whenOn(taskId, () => this.armAndRead(watched)),
    );
    return watched;
  }

  private unwatched(taskId: string): Watched {
    const watched: Watched = {
      taskId,
      viewers: 0,
      closed: false,
      turns: 0,
      watch: null,
      arming: null,
      list: new VersionedStream({ same: sameDocuments }),
      reads: new CoalescedRun(() => this.readOn(watched, 0)),
    };
    return watched;
  }

  private readsOf(watched: Watched): CoalescedRun {
    const turns = watched.turns;
    return new CoalescedRun(() => this.readOn(watched, turns));
  }

  private async leave(watched: Watched): Promise<void> {
    watched.viewers -= 1;
    if (watched.viewers > 0) {
      return;
    }
    watched.closed = true;
    if (this.watched.get(watched.taskId) === watched) {
      this.watched.delete(watched.taskId);
    }
    await this.drop(watched);
  }

  private async armAndRead(watched: Watched): Promise<void> {
    const turns = watched.turns;
    try {
      if (watched.closed) {
        return;
      }
      await this.arm(watched);
    } catch (error) {
      this.logger.error("the folder of a task could not be watched", {
        err: error,
      });
    }
    if (watched.turns === turns) {
      await this.rescanFolder(watched);
    }
  }

  private arm(watched: Watched): Promise<void> {
    if (watched.closed || watched.watch !== null) {
      return Promise.resolve();
    }
    if (watched.arming?.turns === watched.turns) {
      return watched.arming.done;
    }
    const arming: Arming = {
      turns: watched.turns,
      done: Promise.allSettled([this.armed(watched)]).then(() =>
        this.subscribe(watched),
      ),
    };
    arming.done = arming.done.finally(() => {
      if (watched.arming === arming) {
        watched.arming = null;
      }
    });
    watched.arming = arming;
    return arming.done;
  }

  private armed(watched: Watched): Promise<void> {
    return watched.arming?.done ?? Promise.resolve();
  }

  private async subscribe(watched: Watched): Promise<void> {
    const turns = watched.turns;
    const subscription: Subscription = { watch: null, lost: false };
    const watch = await this.inLine(watched.taskId, () =>
      this.isStale(watched, turns)
        ? Promise.resolve(null)
        : this.worktrees.watchTaskFolder(watched.taskId, {
            keep: (name) => this.documents.isDocument(name),
            onSignal: (signal) => {
              this.signalled({ watched, subscription, signal });
            },
          }),
    );
    if (watch === null) {
      return;
    }
    subscription.watch = watch;
    if (this.isStale(watched, turns)) {
      await this.release(watched.taskId, watch);
      return;
    }
    watched.watch = watch;
    if (subscription.lost) {
      this.signals.runBehind(() => this.lose(watched, watch));
    }
  }

  private isStale(watched: Watched, turns: number): boolean {
    return watched.closed || watched.turns !== turns;
  }

  private signalled({
    watched,
    subscription,
    signal,
  }: {
    watched: Watched;
    subscription: Subscription;
    signal: FileWatchSignal;
  }): void {
    const watch = subscription.watch;
    if (signal === "lost" && watch === null) {
      subscription.lost = true;
      return;
    }
    if (watch === null || watched.watch !== watch) {
      return;
    }
    if (signal === "changed") {
      this.signals.runBehind(() => this.signals.rescan(watched.taskId));
      return;
    }
    this.signals.runBehind(() => this.lose(watched, watch));
  }

  private async lose(watched: Watched, watch: FileWatch): Promise<void> {
    watched.watch = null;
    await this.release(watched.taskId, watch);
    await Promise.allSettled([this.armed(watched)]);
    await this.signals.rescan(watched.taskId);
  }

  private async drop(watched: Watched): Promise<void> {
    const watch = watched.watch;
    watched.watch = null;
    if (watch !== null) {
      await this.release(watched.taskId, watch);
    }
  }

  private release(taskId: string, watch: FileWatch): Promise<void> {
    return this.inLine(taskId, async () => {
      try {
        await watch.stop();
      } catch (error) {
        this.logger.error("the watch of a task folder could not be stopped", {
          err: error,
        });
      }
    });
  }

  private inLine<T>(taskId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.lines.get(taskId) ?? Promise.resolve();
    const done = previous.then(work);
    const settled = done.then(
      () => undefined,
      () => undefined,
    );
    this.lines.set(taskId, settled);
    void settled.then(() => {
      if (this.lines.get(taskId) === settled) {
        this.lines.delete(taskId);
      }
    });
    return done;
  }

  private rescanFolder(watched: Watched): Promise<void> {
    return watched.reads.run();
  }

  private readOn(watched: Watched, turns: number): Promise<void> {
    return watched.turns === turns ? this.read(watched) : Promise.resolve();
  }

  private async read(watched: Watched): Promise<void> {
    if (watched.closed) {
      return;
    }
    try {
      watched.list.publish(await this.documents.read(watched.taskId));
    } catch (error) {
      this.logger.error("the documents of a task could not be read", {
        err: error,
      });
    }
  }
}
