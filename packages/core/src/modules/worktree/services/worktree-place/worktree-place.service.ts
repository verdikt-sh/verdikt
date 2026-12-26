import { Inject, Injectable } from "@nestjs/common";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import type {
  RepoPlace,
  WorktreePlace,
  WorktreeStart,
} from "@repo/core/modules/worktree/domain/worktree/worktree.types";

@Injectable()
export class WorktreePlaceService {
  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
  ) {}

  public async placeOf(taskId: string): Promise<WorktreePlace | null> {
    return (await this.placesOf([taskId])).get(taskId) ?? null;
  }

  public async placesOf(
    taskIds: readonly string[],
  ): Promise<Map<string, WorktreePlace>> {
    const found = await this.worktrees.findByIds(taskIds);
    return new Map(
      found
        .filter((worktree) => worktree.isReady())
        .map(({ taskId, path, repoId }) => [taskId, { path, repoId }]),
    );
  }

  public async startOf(taskId: string): Promise<WorktreeStart> {
    const worktree = await this.worktrees.getById(taskId);
    return {
      repoId: worktree?.repoId ?? null,
      startRef: worktree?.startRef ?? null,
    };
  }

  public inRepo(place: WorktreePlace | null): RepoPlace | null {
    const repoId = place?.repoId ?? null;
    return place === null || repoId === null
      ? null
      : { path: place.path, repoId };
  }
}
