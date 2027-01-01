import { Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type PickedUpTask,
  TaskService,
} from "@repo/core/modules/task/task.service";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { LockedCopiesContentService } from "@repo/core/modules/team/services/locked-copies/locked-copies-content.service";
import { LockedCopiesFilesService } from "@repo/core/modules/team/services/locked-copies/locked-copies-files.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@Injectable()
export class LockedCopiesService {
  readonly #signatures = new Map<string, string>();
  readonly #waiting = new Set<string>();
  readonly #writing = new Set<string>();
  readonly #queue = new KeyedQueue();
  private readonly logger: LoggerPort;

  public constructor(
    private readonly tasks: TaskService,
    private readonly board: BoardService,
    private readonly content: LockedCopiesContentService,
    private readonly files: LockedCopiesFilesService,
    private readonly worktrees: WorktreeService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "team" });
    board.follow((taskIds, origin) => {
      if (origin !== "copies") {
        void this.rewrite(taskIds);
      }
    });
  }

  public async rewrite(taskIds: readonly string[] | null): Promise<void> {
    try {
      const pickedUp = await this.tasks.pickedUp();
      const touched = taskIds === null ? null : new Set(taskIds);
      await Promise.all(
        pickedUp
          .filter(({ taskId }) => touched === null || touched.has(taskId))
          .map((task) => this.queued(task.taskId, () => this.rewritten(task))),
      );
    } catch (error) {
      this.logger.warn("the locked copies could not be rewritten", {
        err: error,
      });
    }
  }

  public async complete(taskId: string): Promise<void> {
    this.#signatures.delete(taskId);
    await this.rewrite([taskId]);
  }

  public async retry(): Promise<void> {
    await Promise.all(
      [...new Set([...this.#waiting, ...this.#writing])].map((taskId) =>
        this.queued(taskId, async () => {
          if (this.#waiting.has(taskId)) {
            await this.found(taskId);
          }
        }),
      ),
    );
  }

  private queued(taskId: string, work: () => Promise<void>): Promise<void> {
    return this.#queue.run(taskId, work).catch((error: unknown) => {
      this.logger.warn("the locked copies of a task could not be rewritten", {
        err: error,
        taskId,
      });
    });
  }

  private async rewritten(task: PickedUpTask): Promise<void> {
    this.#writing.add(task.taskId);
    try {
      await this.written(task);
    } finally {
      this.#writing.delete(task.taskId);
    }
  }

  private async found(taskId: string): Promise<void> {
    const task = (await this.tasks.pickedUp()).find(
      (picked) => picked.taskId === taskId,
    );
    if (task !== undefined) {
      await this.written(task);
    }
  }

  private async written({
    taskId,
    title,
    taskFolder,
  }: PickedUpTask): Promise<void> {
    const detail = await this.board.task(taskId);
    if (detail === null) {
      this.#signatures.delete(taskId);
      this.#waiting.delete(taskId);
      return;
    }
    if (detail.task.title !== title) {
      await this.tasks.retitlePickedUp(taskId, detail.task.title);
    }
    const folder = this.files.taskFolderOf(
      detail.documents.map(({ path }) => path),
    );
    if (folder !== null && folder !== taskFolder) {
      await this.tasks.followPickedUpFolder(taskId, folder);
    }
    const signature = this.content.signatureOf(detail);
    if (this.#signatures.get(taskId) === signature) {
      return;
    }
    this.#signatures.delete(taskId);
    const content = await this.content.ofDetail(detail);
    const written = await this.worktrees.writeLockedCopies({
      taskId,
      content,
      folder: folder ?? taskFolder,
    });
    if (written === null) {
      return;
    }
    if (content.kept.length > 0) {
      this.#waiting.add(taskId);
      return;
    }
    this.#waiting.delete(taskId);
    this.#signatures.set(taskId, signature);
  }
}
