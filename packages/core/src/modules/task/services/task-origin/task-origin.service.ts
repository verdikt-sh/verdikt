import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  PICKED_UP_TASK_REPOSITORY,
  type PickedUpTaskRepositoryPort,
} from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository.port";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import type { PickedUpTaskAggregate } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import type { TaskAggregate } from "@repo/core/modules/task/domain/task/task.aggregate";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export interface TaskOrigin {
  orgId: string | null;
  owner: string;
  repo: { name: string; remote: string | null };
}

@Injectable()
export class TaskOriginService {
  public constructor(
    @Inject(TASK_REPOSITORY) private readonly tasks: TaskRepositoryPort,
    @Inject(PICKED_UP_TASK_REPOSITORY)
    private readonly pickedUp: PickedUpTaskRepositoryPort,
    private readonly preferences: PreferenceService,
    private readonly repos: RepoService,
    private readonly worktrees: WorktreeService,
    private readonly clock: ClockService,
  ) {}

  public async originOf(taskId: string): Promise<TaskOrigin | null> {
    const [own, picked] = await Promise.all([
      this.tasks.getById(taskId),
      this.pickedUp.getById(taskId),
    ]);
    if (own !== null) {
      return this.ownOrigin(own);
    }
    return picked === null ? null : this.pickedUpOrigin(picked);
  }

  private async ownOrigin(task: TaskAggregate): Promise<TaskOrigin> {
    const local = await this.preferences.get("localIdentity");
    return {
      orgId: task.orgId === local?.orgId ? null : task.orgId,
      owner: task.owner,
      repo: { name: task.repoName, remote: task.repoRemote },
    };
  }

  private async pickedUpOrigin(
    task: PickedUpTaskAggregate,
  ): Promise<TaskOrigin> {
    const [identity, remote] = await Promise.all([
      this.preferences.writeIdentity(this.clock.now(), task.orgId),
      this.remoteOf(task.taskId),
    ]);
    return {
      orgId: task.orgId,
      owner: identity.owner,
      repo: { name: task.repoName, remote },
    };
  }

  private async remoteOf(taskId: string): Promise<string | null> {
    const place = await this.worktrees.repoPlaceOf(taskId);
    if (place === null) {
      return null;
    }
    try {
      return await this.repos.remoteOf(await this.repos.get(place.repoId));
    } catch {
      return null;
    }
  }
}
