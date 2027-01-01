import { Injectable } from "@nestjs/common";
import { VersionedStream } from "@repo/core/libs/async/versioned-stream";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  MemberTaskDetail,
  MemberTaskRead,
} from "@repo/core/modules/team/domain/board/board.types";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { MemberDocumentService } from "@repo/core/modules/team/services/member-document/member-document.service";
import { MemberTaskWarmingService } from "@repo/core/modules/team/services/member-task-warming/member-task-warming.service";

export interface WatchMemberTaskInput {
  taskId: string;
  after: number;
}

export interface WatchMemberTaskOptions {
  signal?: AbortSignal | undefined;
}

interface Watched {
  stream: VersionedStream<MemberTaskDetail | null>;
  viewers: number;
  left: AbortController;
}

interface Loading {
  again: boolean;
  retried: boolean;
}

interface Publish {
  taskId: string;
  watched: Watched;
  isShownOnly: boolean;
}

interface Load extends Omit<Publish, "isShownOnly"> {
  detail: MemberTaskDetail;
}

function sameDetail(
  shown: MemberTaskDetail | null,
  detail: MemberTaskDetail | null,
): boolean {
  return JSON.stringify(shown) === JSON.stringify(detail);
}

@Injectable()
export class MemberTaskService {
  readonly #watched = new Map<string, Watched>();
  readonly #loading = new Map<string, Loading>();
  readonly #failed = new Map<string, ReadonlySet<string>>();
  private readonly logger: LoggerPort;

  public constructor(
    private readonly board: BoardService,
    private readonly memberDocuments: MemberDocumentService,
    private readonly warming: MemberTaskWarmingService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "team" });
    board.follow((taskIds, origin) => {
      void this.refresh(taskIds, { isShownOnly: origin === "copies" });
    });
  }

  public async read(taskId: string): Promise<MemberTaskRead | null> {
    const detail = await this.detailOf(taskId);
    const watched = this.#watched.get(taskId) ?? null;
    watched?.stream.publish(detail);
    return detail === null
      ? null
      : { ...detail, next: watched?.stream.latest?.next ?? 0 };
  }

  public retryFailed(): void {
    const taskIds = [...this.#failed.keys()];
    this.#failed.clear();
    for (const loading of this.#loading.values()) {
      loading.again = true;
      loading.retried = true;
    }
    void this.refresh(taskIds, { isShownOnly: false });
  }

  public async *watch(
    { taskId, after }: WatchMemberTaskInput,
    { signal }: WatchMemberTaskOptions = {},
  ): AsyncGenerator<MemberTaskRead | null> {
    const watched = this.view(taskId);
    try {
      if (watched.stream.latest === null) {
        await this.publish({ taskId, watched, isShownOnly: false });
      }
      for await (const { value, next } of watched.stream.changes({
        after,
        signal,
      })) {
        yield value === null ? null : { ...value, next };
      }
    } finally {
      this.leave(taskId, watched);
    }
  }

  private async refresh(
    taskIds: readonly string[] | null,
    { isShownOnly }: { isShownOnly: boolean },
  ): Promise<void> {
    for (const taskId of taskIds ?? [...this.#watched.keys()]) {
      const watched = this.#watched.get(taskId) ?? null;
      try {
        if (watched !== null) {
          await this.publish({ taskId, watched, isShownOnly });
        }
      } catch (error) {
        this.logger.warn("a member task could not be read again", {
          err: error,
          taskId,
        });
      }
    }
  }

  private async detailOf(taskId: string): Promise<MemberTaskDetail | null> {
    const detail = await this.board.task(taskId);
    return detail === null ? null : this.memberDocuments.withReadings(detail);
  }

  private async publish({
    taskId,
    watched,
    isShownOnly,
  }: Publish): Promise<void> {
    const detail = await this.detailOf(taskId);
    watched.stream.publish(detail);
    if (detail !== null && !isShownOnly) {
      void this.load({ taskId, watched, detail });
      void this.warm(taskId, watched);
    }
  }

  private async warm(taskId: string, { left }: Watched): Promise<void> {
    await this.memberDocuments.settled();
    if (!this.#failed.has(taskId)) {
      await this.warming.onOpen({ taskId }, { signal: left.signal });
    }
  }

  private async load({ taskId, watched, detail }: Load): Promise<void> {
    const running = this.#loading.get(taskId);
    if (running !== undefined) {
      running.again = true;
      return;
    }
    const failed = this.#failed.get(taskId) ?? new Set<string>();
    const wanted = detail.documents.filter(
      ({ contentHash }) => !failed.has(contentHash),
    );
    if (wanted.length === 0) {
      return;
    }
    const loading: Loading = { again: false, retried: false };
    this.#loading.set(taskId, loading);
    let loaded = 0;
    try {
      const outcome = await this.memberDocuments.load(wanted, {
        signal: watched.left.signal,
      });
      loaded = outcome.loaded;
      if (
        outcome.failed.length > 0 &&
        !loading.retried &&
        this.#watched.get(taskId) === watched
      ) {
        this.#failed.set(taskId, new Set([...failed, ...outcome.failed]));
      }
    } catch (error) {
      this.logger.warn("the documents of a member task could not be loaded", {
        err: error,
        taskId,
      });
    } finally {
      this.#loading.delete(taskId);
    }
    const current = this.#watched.get(taskId) ?? null;
    if ((loading.again || loaded > 0) && current !== null) {
      await this.publish({
        taskId,
        watched: current,
        isShownOnly: false,
      }).catch((error: unknown) => {
        this.logger.warn("a member task could not be read again", {
          err: error,
          taskId,
        });
      });
    }
  }

  private view(taskId: string): Watched {
    const watched = this.#watched.get(taskId) ?? {
      stream: new VersionedStream<MemberTaskDetail | null>({
        same: sameDetail,
      }),
      viewers: 0,
      left: new AbortController(),
    };
    watched.viewers += 1;
    this.#watched.set(taskId, watched);
    return watched;
  }

  private leave(taskId: string, watched: Watched): void {
    watched.viewers -= 1;
    if (watched.viewers === 0) {
      this.#watched.delete(taskId);
      this.#failed.delete(taskId);
      watched.left.abort();
    }
  }
}
