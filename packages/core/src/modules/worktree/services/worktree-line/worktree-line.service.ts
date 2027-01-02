import { dirname } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import type { WorktreeAggregate } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";

type Work<T> = () => Promise<T>;

type WorktreeWork<T> = (worktree: WorktreeAggregate | null) => Promise<T>;

type Turn = <T>(path: string, work: Work<T>) => Promise<T>;

@Injectable()
export class WorktreeLineService {
  private readonly ofOneWorktree = new KeyedQueue();
  private readonly additions = new KeyedQueue();
  private readonly removals = new KeyedQueue();

  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
  ) {}

  public at<T>(path: string, work: Work<T>): Promise<T> {
    return this.ofOneWorktree.run(path, work);
  }

  public add<T>(repoFolder: string, work: Work<T>): Promise<T> {
    return this.additions.run(repoFolder, work);
  }

  public busyPaths(): string[] {
    return this.ofOneWorktree.keys();
  }

  public onWorktree<T>(taskId: string, work: WorktreeWork<T>): Promise<T> {
    return this.inTurn({ taskId, work }, (path, turn) => this.at(path, turn));
  }

  public onRemoval<T>(taskId: string, work: WorktreeWork<T>): Promise<T> {
    return this.inTurn({ taskId, work }, (path, turn) =>
      this.at(path, () => this.removals.run(dirname(path), turn)),
    );
  }

  public onRecreation<T>(taskId: string, work: WorktreeWork<T>): Promise<T> {
    return this.inTurn({ taskId, work }, (path, turn) =>
      this.at(path, () => this.add(dirname(path), turn)),
    );
  }

  private async inTurn<T>(
    { taskId, work }: { taskId: string; work: WorktreeWork<T> },
    turn: Turn,
  ): Promise<T> {
    const queued = await this.ownedBy(taskId);
    if (queued === null) {
      return work(null);
    }
    const ran = await turn(queued.path, async () => {
      const worktree = await this.ownedBy(taskId);
      const moved = worktree !== null && worktree.path !== queued.path;
      return moved ? null : { result: await work(worktree) };
    });
    return ran === null ? this.inTurn({ taskId, work }, turn) : ran.result;
  }

  private async ownedBy(taskId: string): Promise<WorktreeAggregate | null> {
    const worktree = await this.worktrees.getById(taskId);
    return worktree?.ownsFolder() === true ? worktree : null;
  }
}
