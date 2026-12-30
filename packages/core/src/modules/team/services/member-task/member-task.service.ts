import { Injectable } from "@nestjs/common";
import { VersionedStream } from "@repo/core/libs/async/versioned-stream";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  MemberTaskDetail,
  MemberTaskRead,
} from "@repo/core/modules/team/domain/board/board.types";
import {
  type BoardSpace,
  BoardService,
} from "@repo/core/modules/team/services/board/board.service";
import { MemberDocumentService } from "@repo/core/modules/team/services/member-document/member-document.service";

export interface WatchMemberTaskInput {
  taskId: string;
  after: number;
  space: BoardSpace;
}

export interface WatchMemberTaskOptions {
  signal?: AbortSignal | undefined;
}

interface Watched {
  taskId: string;
  space: BoardSpace;
  stream: VersionedStream<MemberTaskDetail | null>;
  viewers: number;
  left: AbortController;
}

interface Loading {
  again: boolean;
  retried: boolean;
}

interface Publish {
  key: string;
  watched: Watched;
}

interface Load extends Publish {
  detail: MemberTaskDetail;
}

function keyOf(taskId: string, space: BoardSpace): string {
  const where =
    space === "shown" ? "shown" : `space/${space.orgId ?? "personal"}`;
  return `${where}/${taskId}`;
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
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "team" });
    board.follow((taskIds) => {
      void this.refresh(taskIds);
    });
  }

  public async read(
    taskId: string,
    space: BoardSpace,
  ): Promise<MemberTaskRead | null> {
    const detail = await this.detailOf(taskId, space);
    const watched = this.#watched.get(keyOf(taskId, space)) ?? null;
    watched?.stream.publish(detail);
    return detail === null
      ? null
      : { ...detail, next: watched?.stream.latest?.next ?? 0 };
  }

  public retryFailed(): void {
    const keys = [...this.#failed.keys()];
    this.#failed.clear();
    for (const loading of this.#loading.values()) {
      loading.again = true;
      loading.retried = true;
    }
    void this.refreshKeys(keys);
  }

  public async *watch(
    { taskId, after, space }: WatchMemberTaskInput,
    { signal }: WatchMemberTaskOptions = {},
  ): AsyncGenerator<MemberTaskRead | null> {
    const key = keyOf(taskId, space);
    const watched = this.view(key, { taskId, space });
    try {
      if (watched.stream.latest === null) {
        await this.publish({ key, watched });
      }
      for await (const { value, next } of watched.stream.changes({
        after,
        signal,
      })) {
        yield value === null ? null : { ...value, next };
      }
    } finally {
      this.leave(key, watched);
    }
  }

  private async refresh(taskIds: readonly string[] | null): Promise<void> {
    const touched = taskIds === null ? null : new Set(taskIds);
    await this.refreshKeys(
      [...this.#watched]
        .filter(([, { taskId }]) => touched?.has(taskId) ?? true)
        .map(([key]) => key),
    );
  }

  private async refreshKeys(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      const watched = this.#watched.get(key) ?? null;
      if (watched === null) {
        continue;
      }
      try {
        await this.publish({ key, watched });
      } catch (error) {
        this.logger.warn("a member task could not be read again", {
          err: error,
          taskId: watched.taskId,
        });
      }
    }
  }

  private async detailOf(
    taskId: string,
    space: BoardSpace,
  ): Promise<MemberTaskDetail | null> {
    const detail = await this.board.task(taskId, space);
    return detail === null ? null : this.memberDocuments.withReadings(detail);
  }

  private async publish({ key, watched }: Publish): Promise<void> {
    const detail = await this.detailOf(watched.taskId, watched.space);
    watched.stream.publish(detail);
    if (detail !== null) {
      void this.load({ key, watched, detail });
    }
  }

  private async load({ key, watched, detail }: Load): Promise<void> {
    const { taskId } = watched;
    const running = this.#loading.get(key);
    if (running !== undefined) {
      running.again = true;
      return;
    }
    const failed = this.#failed.get(key) ?? new Set<string>();
    const wanted = detail.documents.filter(
      ({ contentHash }) => !failed.has(contentHash),
    );
    if (wanted.length === 0) {
      return;
    }
    const loading: Loading = { again: false, retried: false };
    this.#loading.set(key, loading);
    let loaded = 0;
    try {
      const outcome = await this.memberDocuments.load(wanted, {
        signal: watched.left.signal,
      });
      loaded = outcome.loaded;
      if (
        outcome.failed.length > 0 &&
        !loading.retried &&
        this.#watched.get(key) === watched
      ) {
        this.#failed.set(key, new Set([...failed, ...outcome.failed]));
      }
    } catch (error) {
      this.logger.warn("the documents of a member task could not be loaded", {
        err: error,
        taskId,
      });
    } finally {
      this.#loading.delete(key);
    }
    const current = this.#watched.get(key) ?? null;
    if ((loading.again || loaded > 0) && current !== null) {
      await this.publish({ key, watched: current }).catch((error: unknown) => {
        this.logger.warn("a member task could not be read again", {
          err: error,
          taskId,
        });
      });
    }
  }

  private view(
    key: string,
    { taskId, space }: Pick<Watched, "taskId" | "space">,
  ): Watched {
    const watched = this.#watched.get(key) ?? {
      taskId,
      space,
      stream: new VersionedStream<MemberTaskDetail | null>({
        same: sameDetail,
      }),
      viewers: 0,
      left: new AbortController(),
    };
    watched.viewers += 1;
    this.#watched.set(key, watched);
    return watched;
  }

  private leave(key: string, watched: Watched): void {
    watched.viewers -= 1;
    if (watched.viewers === 0) {
      this.#watched.delete(key);
      this.#failed.delete(key);
      watched.left.abort();
    }
  }
}
