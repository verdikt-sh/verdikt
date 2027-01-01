import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import {
  RepoService,
  type RepoView,
} from "@repo/core/modules/repo/repo.service";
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
import type {
  TaskFacts,
  TaskState,
} from "@repo/core/modules/task/domain/task/task.types";
import { TaskMapper } from "@repo/core/modules/task/mappers/task.mapper";
import type { TaskResponseDto } from "@repo/core/modules/task/mappers/task.response.dto";
import type { TaskTurn } from "@repo/core/modules/task/services/task-list/task-list.port";
import type { PickUpInput } from "@repo/core/modules/task/services/task-pick-up/task-pick-up.types";
import {
  type WorktreePlace,
  type WorktreeRecreation,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export interface PickedUpTask {
  taskId: string;
  orgId: string;
  title: string;
  taskFolder: string | null;
}

export type { MemberTaskState };

type Refusal = Extract<TaskLock, { kind: "refused" }>["reason"];

@Injectable()
export class TaskPickUpService implements OnModuleInit {
  readonly #mapper = new TaskMapper();
  readonly #ending = new Map<string, Refusal>();
  readonly #forgotten = new Set<string>();

  public constructor(
    @Inject(PICKED_UP_TASK_REPOSITORY)
    private readonly pickedUp: PickedUpTaskRepositoryPort,
    @Inject(TASK_REPOSITORY) private readonly tasks: TaskRepositoryPort,
    private readonly repos: RepoService,
    private readonly worktrees: WorktreeService,
    private readonly flows: FlowService,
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
    const left =
      taskFolder === null
        ? null
        : await this.placeLeft(taskId, ["branch-missing", "repo-missing"]);
    const homeId = left?.repoId ?? null;
    const home = homeId === null ? repo : await this.repos.get(homeId);
    const task = PickedUpTaskAggregate.pickUp({
      ...member,
      taskId,
      taskFolder,
      repoName: home.name,
      at: this.clock.now(),
    });
    return left === null
      ? this.inANewWorktree(task, { repo, lockedCopies })
      : this.backInItsWorktree(task, { previous: null, lockedCopies });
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
    await this.placeLeft(taskId, []);
    const previous = { folder: task.taskFolder };
    task.pickUpAgain({
      title,
      memberName,
      taskFolder,
      memberTaskState,
      at: this.clock.now(),
    });
    return this.backInItsWorktree(task, { previous, lockedCopies });
  }

  private async placeLeft(
    taskId: string,
    replaceable: readonly WorktreeRecreation["kind"][],
  ): Promise<WorktreePlace | null> {
    const place = await this.worktrees.placeOf(taskId);
    const repoId = place?.repoId ?? null;
    if (
      repoId === null ||
      (await this.worktrees.folderOf(taskId)) !== "missing"
    ) {
      return place;
    }
    const { root } = await this.repos.get(repoId);
    const { kind } = await this.worktrees.recreate({
      taskId,
      repoRoot: root,
      branch: "kept",
      codeComes: () => this.flows.codeComes(taskId),
    });
    if (replaceable.includes(kind)) {
      return null;
    }
    if (kind !== "recreated") {
      throw this.notReady(taskId, kind);
    }
    return place;
  }

  private notReady(
    taskId: string,
    cause: WorktreeRecreation["kind"],
  ): PickedUpWorktreeNotReadyException {
    return new PickedUpWorktreeNotReadyException(
      `the worktree of task ${taskId} could not be recreated: ${cause}`,
      { metadata: { cause } },
    );
  }

  private async inANewWorktree(
    task: PickedUpTaskAggregate,
    {
      repo,
      lockedCopies,
    }: { repo: RepoView } & Pick<PickUpInput, "lockedCopies">,
  ): Promise<TaskResponseDto> {
    const { taskId } = task;
    const worktree = await this.worktrees.create(
      {
        taskId,
        repoId: repo.id,
        repoRoot: repo.root,
        repoName: repo.name,
        title: task.taskFolder ?? task.title,
        prompt: task.title,
        lockedCopies,
        lockedFolder: task.taskFolder,
      },
      () => this.pickedUp.save(task),
    );
    const sessions = await this.sessions.forTasks([taskId]);
    return this.#mapper.toPickedUpResponse(task, {
      orgId: task.orgId,
      worktree,
      sessions: sessions.get(taskId) ?? [],
    });
  }

  private async backInItsWorktree(
    task: PickedUpTaskAggregate,
    {
      previous,
      lockedCopies,
    }: { previous: { folder: string | null } | null } & Pick<
      PickUpInput,
      "lockedCopies"
    >,
  ): Promise<TaskResponseDto> {
    const { taskId } = task;
    await this.worktrees.rewriteLockedCopies({
      taskId,
      lockedCopies,
      folder: task.taskFolder,
    });
    await this.pickedUp.save(task);
    if (previous !== null) {
      await this.worktrees.leaveLockedFolder({
        taskId,
        from: previous.folder,
        to: task.taskFolder,
      });
    }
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

  public async factsOf(
    taskIds: readonly string[] | null,
  ): Promise<Map<string, TaskFacts>> {
    const tasks = await (taskIds === null
      ? this.pickedUp.findAll()
      : this.pickedUp.findByIds(taskIds));
    return new Map(
      tasks.map((task) => [
        task.taskId,
        {
          orgId: task.orgId,
          owner: task.memberId,
          mine: false,
          title: task.title,
          repoName: task.repoName,
          listed: !task.isPutDown(),
        },
      ]),
    );
  }

  public async putDown(taskId: string): Promise<boolean> {
    const task = await this.pickedUp.getById(taskId);
    if (task === null || task.isPutDown()) {
      return false;
    }
    const wasOn = task.state === "on";
    await this.ending(taskId, {
      reason: "put-down",
      keep: async () => {
        task.putDown(this.clock.now());
        await this.pickedUp.save(task);
      },
    });
    if (wasOn) {
      this.events.publish(new TaskStateChangedEvent(taskId, "off"));
    }
    return true;
  }

  public async idsIn(orgId: string): Promise<string[]> {
    return (await this.pickedUp.findAll())
      .filter((task) => task.orgId === orgId)
      .map(({ taskId }) => taskId);
  }

  public async forget(taskId: string): Promise<void> {
    const task = await this.pickedUp.getById(taskId);
    if (task === null) {
      return;
    }
    await this.ending(taskId, {
      reason: "gone",
      keep: async () => {
        await this.pickedUp.delete(task);
        this.#forgotten.add(taskId);
      },
    });
    if (task.state === "on") {
      this.events.publish(new TaskStateChangedEvent(taskId, "off"));
    }
    this.events.publish(new PickedUpTaskChangedEvent(taskId));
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
    if (task === null || !task.followMemberTask(state, this.clock.now())) {
      return;
    }
    if ((state === "archived" || state === "gone") && !task.isPutDown()) {
      await this.ending(taskId, {
        reason: state,
        keep: () => this.pickedUp.save(task),
      });
    } else {
      await this.pickedUp.save(task);
    }
    if (before === "on" && task.state === "off") {
      this.events.publish(new TaskStateChangedEvent(taskId, "off"));
    }
    this.events.publish(new PickedUpTaskChangedEvent(taskId));
  }

  private async ending(
    taskId: string,
    { reason, keep }: { reason: Refusal; keep: () => Promise<void> },
  ): Promise<void> {
    this.#ending.set(taskId, reason);
    try {
      await this.sessions.turnOffAll(taskId);
      await keep();
    } finally {
      this.#ending.delete(taskId);
    }
  }

  public async lockOf(taskId: string): Promise<TaskLock> {
    const endingBefore = this.#ending.get(taskId);
    const task = await this.pickedUp.getById(taskId);
    if (task === null) {
      return this.#forgotten.has(taskId) &&
        (await this.tasks.getById(taskId)) === null
        ? { kind: "refused", reason: "gone" }
        : { kind: "none" };
    }
    if (task.isPutDown()) {
      return { kind: "refused", reason: "put-down" };
    }
    const ending = endingBefore ?? this.#ending.get(taskId);
    if (ending !== undefined) {
      return { kind: "refused", reason: ending };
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
