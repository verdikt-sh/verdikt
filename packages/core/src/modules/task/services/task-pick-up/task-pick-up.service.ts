import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  PICKED_UP_TASK_REPOSITORY,
  type PickedUpTaskRepositoryPort,
} from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository.port";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { PickedUpTaskAggregate } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import { TaskMapper } from "@repo/core/modules/task/mappers/task.mapper";
import type { TaskResponseDto } from "@repo/core/modules/task/mappers/task.response.dto";
import {
  type LockedCopiesProvider,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export interface PickUpInput {
  taskId: string;
  repoId: string;
  orgId: string;
  memberId: string;
  memberName: string;
  title: string;
  taskFolder: string | null;
  lockedCopies: LockedCopiesProvider;
}

export interface PickedUpTask {
  taskId: string;
  title: string;
}

@Injectable()
export class TaskPickUpService {
  readonly #mapper = new TaskMapper();

  public constructor(
    @Inject(PICKED_UP_TASK_REPOSITORY)
    private readonly pickedUp: PickedUpTaskRepositoryPort,
    @Inject(TASK_REPOSITORY) private readonly tasks: TaskRepositoryPort,
    private readonly repos: RepoService,
    private readonly worktrees: WorktreeService,
    private readonly clock: ClockService,
  ) {}

  public async pickUp({
    taskId,
    repoId,
    taskFolder,
    lockedCopies,
    ...member
  }: PickUpInput): Promise<TaskResponseDto> {
    const repo = await this.repos.get(repoId);
    const [own, picked] = await Promise.all([
      this.tasks.getById(taskId),
      this.pickedUp.getById(taskId),
    ]);
    if (own !== null || picked !== null) {
      throw new ArgumentInvalidException("a task already has this id");
    }
    const task = PickedUpTaskAggregate.pickUp({
      ...member,
      taskId,
      repoName: repo.name,
      at: this.clock.now(),
    });
    const worktree = await this.worktrees.create(
      {
        taskId,
        repoId: repo.id,
        repoRoot: repo.root,
        repoName: repo.name,
        title: taskFolder ?? task.title,
        prompt: task.title,
        lockedCopies,
      },
      () => this.pickedUp.save(task),
    );
    return this.#mapper.toPickedUpResponse(task, { worktree, sessions: [] });
  }

  public async all(): Promise<PickedUpTask[]> {
    const tasks = await this.pickedUp.findAll();
    return tasks.map(({ taskId, title }) => ({ taskId, title }));
  }

  public async isPickedUp(taskId: string): Promise<boolean> {
    return (await this.pickedUp.getById(taskId)) !== null;
  }

  public async retitle(taskId: string, title: string): Promise<void> {
    const task = await this.pickedUp.getById(taskId);
    if (task?.retitle(title) === true) {
      await this.pickedUp.save(task);
    }
  }

  public async lockedFolderOf(taskId: string): Promise<string | null> {
    return (await this.isPickedUp(taskId))
      ? this.worktrees.lockedFolderOf(taskId)
      : null;
  }
}
