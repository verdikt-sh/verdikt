import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  SessionService,
  type TaskLock,
} from "@repo/core/modules/session/session.service";
import {
  PICKED_UP_TASK_REPOSITORY,
  type PickedUpTaskRepositoryPort,
} from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository.port";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { PickedUpTaskChangedEvent } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task-changed.event";
import {
  type MemberTaskState,
  PickedUpTaskAggregate,
} from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import { PickedUpWorktreeNotReadyException } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.exceptions";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import type { TaskState } from "@repo/core/modules/task/domain/task/task.types";
import { TaskMapper } from "@repo/core/modules/task/mappers/task.mapper";
import type { TaskResponseDto } from "@repo/core/modules/task/mappers/task.response.dto";
import type { TaskTurn } from "@repo/core/modules/task/services/task-list/task-list.port";
import type { PickUpInput } from "@repo/core/modules/task/services/task-pick-up/task-pick-up.types";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export interface PickedUpTask {
  taskId: string;
  orgId: string;
  title: string;
  taskFolder: string | null;
}

export type { MemberTaskState };

@Injectable()
export class TaskPickUpService implements OnModuleInit {
  readonly #mapper = new TaskMapper();

  public constructor(
    @Inject(PICKED_UP_TASK_REPOSITORY)
    private readonly pickedUp: PickedUpTaskRepositoryPort,
    @Inject(TASK_REPOSITORY) private readonly tasks: TaskRepositoryPort,
    private readonly repos: RepoService,
    private readonly worktrees: WorktreeService,
    private readonly sessions: SessionService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
  ) {}

  public onModuleInit(): void {
    this.sessions.lockWith(this);
  }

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
    if (own !== null || (picked !== null && !picked.isPutDown())) {
      throw new ArgumentInvalidException("a task already has this id");
    }
    if (picked !== null) {
      return this.pickedUpAgain(picked, {
        ...member,
        taskFolder,
        lockedCopies,
      });
    }
    const task = PickedUpTaskAggregate.pickUp({
      ...member,
      taskId,
      taskFolder,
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
        lockedFolder: taskFolder,
      },
      () => this.pickedUp.save(task),
    );
    return this.#mapper.toPickedUpResponse(task, {
      orgId: task.orgId,
      worktree,
      sessions: [],
    });
  }

  private async pickedUpAgain(
    task: PickedUpTaskAggregate,
    {
      title,
      memberName,
      taskFolder,
      memberTaskState,
      lockedCopies,
    }: Pick<
      PickUpInput,
      "title" | "memberName" | "taskFolder" | "memberTaskState" | "lockedCopies"
    >,
  ): Promise<TaskResponseDto> {
    const { taskId } = task;
    if ((await this.worktrees.placeOf(taskId)) === null) {
      throw new PickedUpWorktreeNotReadyException(
        `the worktree of task ${taskId} is not ready`,
      );
    }
    const from = task.taskFolder;
    task.pickUpAgain({ title, memberName, taskFolder, memberTaskState });
    await this.worktrees.rewriteLockedCopies({
      taskId,
      lockedCopies,
      folder: task.taskFolder,
    });
    await this.pickedUp.save(task);
    await this.worktrees.leaveLockedFolder({
      taskId,
      from,
      to: task.taskFolder,
    });
    this.events.publish(new TaskStateChangedEvent(taskId, "on"));
    const [worktrees, sessions] = await Promise.all([
      this.worktrees.forTasks([taskId]),
      this.sessions.forTasks([taskId]),
    ]);
    const worktree = worktrees.get(taskId);
    if (worktree === undefined) {
      throw new Error(`no worktree view was given for task ${taskId}`);
    }
    return this.#mapper.toPickedUpResponse(task, {
      orgId: task.orgId,
      worktree,
      sessions: sessions.get(taskId) ?? [],
    });
  }

  public async all(): Promise<PickedUpTask[]> {
    const tasks = await this.pickedUp.findAll();
    return tasks
      .filter((task) => !task.isPutDown())
      .map(({ taskId, orgId, title, taskFolder }) => ({
        taskId,
        orgId,
        title,
        taskFolder,
      }));
  }

  public async putDown(taskId: string): Promise<boolean> {
    const task = await this.pickedUp.getById(taskId);
    if (task === null || task.isPutDown()) {
      return false;
    }
    await this.sessions.turnOffAll(taskId);
    const wasOn = task.state === "on";
    task.putDown(this.clock.now());
    await this.pickedUp.save(task);
    if (wasOn) {
      this.events.publish(new TaskStateChangedEvent(taskId, "off"));
    }
    return true;
  }

  public async leaveOrganisation(orgId: string): Promise<void> {
    const left = (await this.pickedUp.findAll()).filter(
      (task) => task.orgId === orgId,
    );
    for (const task of left) {
      await this.sessions.turnOffAll(task.id);
      await this.pickedUp.delete(task);
      this.events.publish(new PickedUpTaskChangedEvent(task.id));
    }
  }

  public async isPickedUp(taskId: string): Promise<boolean> {
    return (await this.pickedUp.getById(taskId)) !== null;
  }

  public async turn({ taskId, state }: TaskTurn): Promise<boolean> {
    const task = await this.pickedUp.getById(taskId);
    if (task === null || !task.turn(state, this.clock.now())) {
      return false;
    }
    await this.pickedUp.save(task);
    return true;
  }

  public async stateOf(taskId: string): Promise<TaskState | null> {
    return (await this.pickedUp.getById(taskId))?.state ?? null;
  }

  public async relaunches(taskId: string): Promise<boolean> {
    const task = await this.pickedUp.getById(taskId);
    return task?.state === "on";
  }

  public async turnedOnIds(): Promise<string[]> {
    const tasks = await this.pickedUp.findAll();
    return tasks
      .filter((task) => task.state === "on")
      .map(({ taskId }) => taskId);
  }

  public async retitle(taskId: string, title: string): Promise<void> {
    const task = await this.pickedUp.getById(taskId);
    if (task?.retitle(title) === true) {
      await this.pickedUp.save(task);
    }
  }

  public async followFolder(taskId: string, taskFolder: string): Promise<void> {
    const task = await this.pickedUp.getById(taskId);
    if (task === null) {
      return;
    }
    const from = task.taskFolder;
    if (!task.followFolder(taskFolder)) {
      return;
    }
    await this.sessions.turnOffAll(taskId);
    await this.pickedUp.save(task);
    await this.worktrees.leaveLockedFolder({ taskId, from, to: taskFolder });
  }

  public async followMemberTask(
    taskId: string,
    state: MemberTaskState,
  ): Promise<void> {
    const task = await this.pickedUp.getById(taskId);
    const before = task?.state;
    if (task === null || !task.followMemberTask(state)) {
      return;
    }
    if (task.hasEnded() && !task.isPutDown()) {
      await this.sessions.turnOffAll(taskId);
    }
    await this.pickedUp.save(task);
    if (before === "on" && task.state === "off") {
      this.events.publish(new TaskStateChangedEvent(taskId, "off"));
    }
    this.events.publish(new PickedUpTaskChangedEvent(taskId));
  }

  public async lockOf(taskId: string): Promise<TaskLock> {
    const task = await this.pickedUp.getById(taskId);
    if (task === null) {
      return { kind: "none" };
    }
    if (task.isPutDown()) {
      return { kind: "refused", reason: "put-down" };
    }
    if (
      task.memberTaskState === "archived" ||
      task.memberTaskState === "gone"
    ) {
      return { kind: "refused", reason: task.memberTaskState };
    }
    return {
      kind: "folder",
      folder: await this.worktrees.lockedFolderOf(taskId, task.taskFolder),
    };
  }
}
