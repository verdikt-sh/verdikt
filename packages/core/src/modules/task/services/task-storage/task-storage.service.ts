import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  DeviceStorageService,
  type MatchedPaths,
  type MatchingInput,
  type RemoveMatchesInput,
  type StoredPath,
  type StoredSize,
  type StoredTask,
  type TaskStorageSource,
  type TaskWorktree,
} from "@repo/core/modules/device-storage/device-storage.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  type SessionView,
  SessionService,
} from "@repo/core/modules/session/session.service";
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
import type { TaskState } from "@repo/core/modules/task/domain/task/task.types";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

const KEPT_IN_REPOSITORIES = ["run-code", "uncommitted-files"] as const;

interface HeldTask {
  id: string;
  title: string;
  orgId: string;
  state: TaskState;
  touchedAt: number;
  repository: string | null;
  archivedAt: number | null;
}

function ownTask(task: TaskAggregate): HeldTask {
  return {
    id: task.id,
    title: task.title,
    orgId: task.orgId,
    state: task.state,
    touchedAt: Math.max(task.createdAt.getTime(), task.updatedAt.getTime()),
    repository: task.repoName,
    archivedAt: task.archivedAt?.getTime() ?? null,
  };
}

function pickedUpTask(task: PickedUpTaskAggregate): HeldTask {
  return {
    id: task.taskId,
    title: task.title,
    orgId: task.orgId,
    state: task.state,
    touchedAt: Math.max(task.createdAt.getTime(), task.updatedAt.getTime()),
    repository: task.repoName,
    archivedAt: null,
  };
}

type SpaceOf = (orgId: string) => string | null;

function isInUse(
  task: Pick<HeldTask, "state"> | undefined,
  sessions: readonly SessionView[],
): boolean {
  return task?.state === "on" || sessions.some(({ state }) => state === "on");
}

@Injectable()
export class TaskStorageService implements OnModuleInit, TaskStorageSource {
  public constructor(
    @Inject(TASK_REPOSITORY) private readonly tasks: TaskRepositoryPort,
    @Inject(PICKED_UP_TASK_REPOSITORY)
    private readonly pickedUp: PickedUpTaskRepositoryPort,
    private readonly tasksWorktrees: WorktreeService,
    private readonly sessions: SessionService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
    private readonly storage: DeviceStorageService,
  ) {}

  public onModuleInit(): void {
    this.storage.tasksWith(this);
    for (const kind of KEPT_IN_REPOSITORIES) {
      this.storage.holdRemovalWith({ kind, held: (ids) => this.unknown(ids) });
    }
  }

  public async tasksOf(ids: readonly string[]): Promise<StoredTask[]> {
    const [held, spaceOf] = await Promise.all([
      this.heldAmong(ids),
      this.spaces(),
    ]);
    return held.map(({ id, title, repository, orgId, archivedAt }) => {
      const organisationId = spaceOf(orgId);
      return {
        id,
        title,
        repository,
        organisationId,
        isPersonal: organisationId === null,
        archivedAt,
      };
    });
  }

  private async unknown(
    taskIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const known = new Set((await this.heldAmong(taskIds)).map(({ id }) => id));
    return new Set(taskIds.filter((id) => !known.has(id)));
  }

  public async inUse(taskIds: readonly string[]): Promise<ReadonlySet<string>> {
    const [held, sessions] = await Promise.all([
      this.heldAmong(taskIds),
      this.sessions.forTasks(taskIds),
    ]);
    const byId = new Map(held.map((task) => [task.id, task]));
    return new Set(
      taskIds.filter((id) => isInUse(byId.get(id), sessions.get(id) ?? [])),
    );
  }

  public async worktrees(): Promise<TaskWorktree[]> {
    const [own, archived, pickedUp] = await Promise.all([
      this.tasks.findAll(),
      this.tasks.findArchived(),
      this.pickedUp.findAll(),
    ]);
    return this.withWorktree([
      ...own.map(ownTask),
      ...archived.map(ownTask),
      ...pickedUp.map(pickedUpTask),
    ]);
  }

  public async worktree(taskId: string): Promise<TaskWorktree | null> {
    const [found] = await this.withWorktree(await this.heldAmong([taskId]));
    return found ?? null;
  }

  public matching(
    input: MatchingInput,
  ): Promise<ReadonlyMap<string, MatchedPaths> | null> {
    return this.tasksWorktrees.ignored.matching(input);
  }

  public remove(input: RemoveMatchesInput): Promise<StoredSize> {
    return this.tasksWorktrees.ignored.remove(input);
  }

  public async documents(taskId: string): Promise<StoredPath[]> {
    const names = await this.tasksWorktrees.taskFolderNames({
      taskId,
      keep: () => true,
    });
    return (await this.tasksWorktrees.ignored.documentSizes(taskId, names)).map(
      ({ path, bytes }) => ({
        path: this.tasksWorktrees.taskFolderFileOf(path)?.name ?? path,
        bytes,
      }),
    );
  }

  public clearFilesSetAside(): Promise<void> {
    return this.tasksWorktrees.ignored.clearLeftAside();
  }

  private async spaces(): Promise<SpaceOf> {
    const [mine, attached] = await Promise.all([
      this.preferences.readable("localIdentity"),
      this.preferences.readable("organisationIdentities"),
    ]);
    if (mine === "unreadable" || attached === "unreadable") {
      throw new Error(
        "The identities that tell whose a task is cannot be read",
      );
    }
    return (orgId) => (orgId === mine.value?.orgId ? null : orgId);
  }

  private async heldAmong(taskIds: readonly string[]): Promise<HeldTask[]> {
    const [own, pickedUp] = await Promise.all([
      this.tasks.findByIds(taskIds),
      this.pickedUp.findByIds(taskIds),
    ]);
    return [...own.map(ownTask), ...pickedUp.map(pickedUpTask)];
  }

  private async withWorktree(
    tasks: readonly HeldTask[],
  ): Promise<TaskWorktree[]> {
    const ids = tasks.map(({ id }) => id);
    const [views, sessions, spaceOf] = await Promise.all([
      this.tasksWorktrees.forTasks(ids),
      this.sessions.forTasks(ids),
      this.spaces(),
    ]);
    return tasks.flatMap((task) => {
      const view = views.get(task.id);
      if (view?.kind !== "worktree" || view.status !== "ready") {
        return [];
      }
      const held = sessions.get(task.id) ?? [];
      return [
        {
          taskId: task.id,
          taskTitle: task.title,
          organisationId: spaceOf(task.orgId),
          isInUse: isInUse(task, held),
          lastUsedAt: Math.max(
            task.touchedAt,
            ...held.map(({ lastActiveAt }) => lastActiveAt.getTime()),
          ),
        },
      ];
    });
  }
}
