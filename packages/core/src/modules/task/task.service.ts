import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import type { SyncOutbox, SyncWriter } from "@repo/core/libs/sync/sync-outbox";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { RepoIdentity } from "@repo/core/modules/repo/repo.service";
import type { TaskLock } from "@repo/core/modules/session/session.service";
import type { CreateTaskProps } from "@repo/core/modules/task/commands/create-task/create-task.command";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
  type TaskReturn,
} from "@repo/core/modules/task/database/task/task.repository.port";
import {
  TaskAggregate,
  type TaskArchive,
  type TaskOwnership,
} from "@repo/core/modules/task/domain/task/task.aggregate";
import type {
  TaskFacts,
  TaskState,
} from "@repo/core/modules/task/domain/task/task.types";
import { TaskMapper } from "@repo/core/modules/task/mappers/task.mapper";
import type { TaskResponseDto } from "@repo/core/modules/task/mappers/task.response.dto";
import {
  type CreateTaskOptions,
  TaskCreationService,
} from "@repo/core/modules/task/services/task-creation/task-creation.service";
import {
  type ArchivedRunSource,
  TASK_LIST,
  type TaskListPort,
} from "@repo/core/modules/task/services/task-list/task-list.port";
import {
  type OwnedTask,
  TaskOrganisationService,
  type TaskOrganisationMoveInput,
} from "@repo/core/modules/task/services/task-organisation/task-organisation.service";
import {
  type TaskOrigin,
  TaskOriginService,
} from "@repo/core/modules/task/services/task-origin/task-origin.service";
import { TaskOutboxService } from "@repo/core/modules/task/services/task-outbox/task-outbox.service";
import type { TaskSaveArgs } from "@repo/core/modules/task/services/task-outbox/task-outbox.types";
import {
  type MemberTaskState,
  type PickedUpTask,
  TaskPickUpService,
} from "@repo/core/modules/task/services/task-pick-up/task-pick-up.service";
import type { PickUpInput } from "@repo/core/modules/task/services/task-pick-up/task-pick-up.types";
import {
  type AgentChoice,
  TaskStartChoiceService,
} from "@repo/core/modules/task/services/task-start-choice/task-start-choice.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import type { StartChoice } from "@repo/sdk/start-choice";

export type { CreateTaskProps } from "@repo/core/modules/task/commands/create-task/create-task.command";

export type {
  CreateTaskOptions,
  MemberTaskState,
  PickedUpTask,
  PickUpInput,
  TaskOrganisationMoveInput,
  TaskOrigin,
};

export type { TaskSaveArgs };

export type {
  TaskArchive,
  TaskFacts,
  TaskOwnership,
  TaskResponseDto,
  TaskState,
};

export interface RemoteTaskRows {
  orgId: string;
  rows: readonly Readonly<Record<string, unknown>>[];
}

export interface ShareableTask {
  taskId: string;
  archived: boolean;
}

export interface TaskSummary extends ShareableTask {
  orgId: string;
  title: string;
  repoName: string;
  repoRemote: string | null;
  branch: string | null;
  state: TaskState;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaskOwner {
  orgId: string;
  owner: string;
}

export type TaskPlace = "live" | "archived";

export interface TaskSharing extends TaskOwner {
  visibility: string;
}

function ownFactsOf(task: TaskAggregate): [string, TaskFacts] {
  const { id, orgId, owner, title, repoName } = task;
  const listed = !task.isArchived();
  return [id, { orgId, owner, mine: true, title, repoName, listed }];
}

function sharingOf(task: TaskAggregate): TaskSharing {
  return {
    orgId: task.orgId,
    owner: task.owner,
    visibility: task.storedVisibility,
  };
}

function summaryOf(task: TaskAggregate): TaskSummary {
  return {
    taskId: task.id,
    orgId: task.orgId,
    archived: task.isArchived(),
    title: task.title,
    repoName: task.repoName,
    repoRemote: task.repoRemote,
    branch: task.branch,
    state: task.state,
    archivedAt: task.archivedAt,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

export type { ArchivedRunSource };

function ownerOfTask(task: TaskAggregate): TaskOwner & { taskId: string } {
  return { taskId: task.id, orgId: task.orgId, owner: task.owner };
}

@Injectable()
export class TaskService implements OnApplicationBootstrap {
  private readonly logger: LoggerPort;
  readonly #mapper = new TaskMapper();

  public constructor(
    @Inject(TASK_REPOSITORY) private readonly tasks: TaskRepositoryPort,
    @Inject(TASK_LIST) private readonly list: TaskListPort,
    private readonly worktrees: WorktreeService,
    private readonly clock: ClockService,
    private readonly outbox: TaskOutboxService,
    private readonly creation: TaskCreationService,
    private readonly startChoices: TaskStartChoiceService,
    private readonly pickUps: TaskPickUpService,
    private readonly organisations: TaskOrganisationService,
    private readonly origins: TaskOriginService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "task" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    try {
      await this.restoreBranches();
    } catch (error) {
      this.logger.error("the branches of new tasks could not be restored", {
        err: error,
      });
    }
  }

  public create(
    props: CreateTaskProps,
    options: CreateTaskOptions,
  ): Promise<TaskResponseDto> {
    return this.creation.create(props, options);
  }

  public startChoice(chosen: AgentChoice | null): Promise<StartChoice> {
    return this.startChoices.read(chosen);
  }

  public originOf(taskId: string): Promise<TaskOrigin | null> {
    return this.origins.originOf(taskId);
  }

  public pickUp(input: PickUpInput): Promise<TaskResponseDto> {
    return this.list.pickUp(input);
  }

  public putDown(taskId: string): Promise<boolean> {
    return this.list.putDown(taskId);
  }

  public pickedUp(): Promise<PickedUpTask[]> {
    return this.pickUps.all();
  }

  public isPickedUp(taskId: string): Promise<boolean> {
    return this.pickUps.isPickedUp(taskId);
  }

  public retitlePickedUp(taskId: string, title: string): Promise<void> {
    return this.list.followMemberTitle(taskId, title);
  }

  public followPickedUpFolder(
    taskId: string,
    taskFolder: string,
  ): Promise<void> {
    return this.list.followMemberFolder(taskId, taskFolder);
  }

  public followMemberTask(
    taskId: string,
    state: MemberTaskState,
  ): Promise<void> {
    return this.list.followMemberTask(taskId, state);
  }

  public lockOf(taskId: string): Promise<TaskLock> {
    return this.pickUps.lockOf(taskId);
  }

  public async stateOf(taskId: string): Promise<TaskState> {
    const task = await this.tasks.getById(taskId);
    return task?.state ?? (await this.pickUps.stateOf(taskId)) ?? "on";
  }

  public async turnedOnIds(): Promise<string[]> {
    const [own, pickedUp] = await Promise.all([
      this.tasks.findTurnedOn(),
      this.pickUps.turnedOnIds(),
    ]);
    return [...own.map(({ id }) => id), ...pickedUp];
  }

  public archive(taskId: string, archive: TaskArchive): Promise<boolean> {
    return this.list.archive(taskId, archive);
  }

  public async archivedDocumentCounts(): Promise<Map<string, number | null>> {
    const archived = await this.tasks.findArchived();
    return new Map(
      archived.map(({ id, archivedDocuments }) => [id, archivedDocuments]),
    );
  }

  public listRunsApartWith(source: ArchivedRunSource): void {
    this.list.listRunsApartWith(source);
  }

  public isArchived(taskId: string): Promise<boolean> {
    return this.list.isArchived(taskId);
  }

  public restore(taskId: string): Promise<TaskResponseDto> {
    return this.list.restore(taskId);
  }

  public turnOn(taskId: string): Promise<boolean> {
    return this.list.turn({ taskId, state: "on" });
  }

  public turnOff(taskId: string): Promise<boolean> {
    return this.list.turn({ taskId, state: "off" });
  }

  public turnOffLeftOn(taskIds: readonly string[]): Promise<void> {
    return this.list.turnOffLeftOn(taskIds);
  }

  public finishTurnOff(taskId: string): Promise<void> {
    return this.list.finishTurnOff(taskId);
  }

  public turnOnUnfinished(): Promise<void> {
    return this.list.turnOnUnfinished();
  }

  public moveToOrganisation(input: TaskOrganisationMoveInput): Promise<void> {
    return this.organisations.moveToOrganisation(input);
  }

  public forgetPickedUp(orgId: string): Promise<void> {
    return this.list.forgetPickedUp(orgId);
  }

  public async leaveOrganisation(orgId: string, to: TaskOwner): Promise<void> {
    await this.forgetPickedUp(orgId);
    await this.organisations.returnToPersonal({ orgId, taskIds: null, to });
  }

  public returnToPersonal(input: TaskReturn): Promise<void> {
    return this.organisations.returnToPersonal(input);
  }

  public organisationToLeave(taskId: string): Promise<TaskOwnership | null> {
    return this.organisations.organisationToLeave(taskId);
  }

  public waitsForServer(taskId: string): Promise<boolean> {
    return this.outbox.waitsForServer(taskId);
  }

  public waitingForServerIn(orgId: string): Promise<string[]> {
    return this.outbox.waitingIn(orgId);
  }

  public sharedOwnerOf(taskId: string): Promise<TaskOwnership | null> {
    return this.organisations.sharedOwnerOf(taskId);
  }

  public conversationOwners(): Promise<OwnedTask[]> {
    return this.organisations.conversationOwners();
  }

  public rowsOfTasks(
    writer: SyncWriter,
    taskIds: readonly string[],
  ): Promise<TaskSaveArgs[]> {
    return this.outbox.rowsOfTasks(writer, taskIds);
  }

  public syncOutboxes(): readonly SyncOutbox[] {
    return [this.outbox];
  }

  public applyRemote({ orgId, rows }: RemoteTaskRows): Promise<void> {
    const tasks = rows.flatMap((row): TaskAggregate[] => {
      const task = this.#mapper.fromRemote({ orgId, row });
      if (task === null) {
        this.logger.warn("a pulled task could not be read, it is skipped");
        return [];
      }
      return [task];
    });
    return this.list.applyRemote(tasks);
  }

  public async ownerOf(taskId: string): Promise<TaskOwner | null> {
    const task = await this.tasks.getById(taskId);
    return task === null ? null : { orgId: task.orgId, owner: task.owner };
  }

  public async orgIdsOf(
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, string | null>> {
    const tasks = await this.tasks.findByIds(taskIds);
    return new Map(tasks.map((task) => [task.id, task.orgId]));
  }

  public async lastOrgIdsOf(
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, string | null>> {
    const tasks = await this.tasks.findByIdsWithDeleted([...new Set(taskIds)]);
    return new Map(tasks.map((task) => [task.id, task.orgId]));
  }

  public async owners(): Promise<(TaskOwner & { taskId: string })[]> {
    return (await this.everyTask()).map(ownerOfTask);
  }

  public async ownersAmong(
    taskIds: readonly string[],
  ): Promise<(TaskOwner & { taskId: string })[]> {
    return (await this.tasks.findByIds(taskIds)).map(ownerOfTask);
  }

  public async factsOf(
    taskIds: readonly string[] | null,
  ): Promise<Map<string, TaskFacts>> {
    const [pickedUp, own] = await Promise.all([
      this.pickUps.factsOf(taskIds),
      taskIds === null ? this.everyTask() : this.tasks.findByIds(taskIds),
    ]);
    return new Map([...pickedUp, ...own.map(ownFactsOf)]);
  }

  public async titleOf(taskId: string): Promise<string | null> {
    return (await this.tasks.getById(taskId))?.title ?? null;
  }

  public async repoOf(taskId: string): Promise<RepoIdentity | null> {
    const task = await this.tasks.getById(taskId);
    return task === null
      ? null
      : { name: task.repoName, remote: task.repoRemote };
  }

  public async createdAtOf(taskId: string): Promise<Date | null> {
    return (await this.tasks.getById(taskId))?.createdAt ?? null;
  }

  public async titlesOf(
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    const tasks = await this.tasks.findByIds(taskIds);
    return new Map(tasks.map(({ id, title }) => [id, title]));
  }

  public async ownershipOf(taskId: string): Promise<TaskOwnership | null> {
    const task = await this.tasks.getById(taskId);
    return task === null ? null : { orgId: task.orgId, owner: task.owner };
  }

  public async sharingsOf(
    taskIds: readonly string[],
  ): Promise<Map<string, TaskSharing>> {
    const tasks = await this.tasks.findByIds(taskIds);
    return new Map(tasks.map((task) => [task.id, sharingOf(task)]));
  }

  public spaceOf(orgId: string, attached: ReadonlySet<string>): string | null {
    return TaskAggregate.spaceOf(orgId, attached);
  }

  public async liveIds(): Promise<string[]> {
    return (await this.tasks.findAll()).map(({ id }) => id);
  }

  public async placesOf(
    taskIds: readonly string[],
  ): Promise<Map<string, TaskPlace>> {
    const tasks = await this.tasks.findByIds(taskIds);
    return new Map(
      tasks.map((task) => [task.id, task.isArchived() ? "archived" : "live"]),
    );
  }

  public async shareable(): Promise<ShareableTask[]> {
    const [live, archived] = await Promise.all([
      this.tasks.findAll(),
      this.tasks.findArchived(),
    ]);
    return [
      ...live.map((task) => ({ taskId: task.id, archived: false })),
      ...archived.map((task) => ({ taskId: task.id, archived: true })),
    ];
  }

  public async summaryOf(taskId: string): Promise<TaskSummary | null> {
    const task = await this.tasks.getById(taskId);
    return task === null ? null : summaryOf(task);
  }

  public async summaries(): Promise<TaskSummary[]> {
    return (await this.everyTask()).map(summaryOf);
  }

  public async restoreBranches(): Promise<void> {
    const unbranched = (await this.tasks.findAll()).filter(
      (task) => task.branch === null,
    );
    if (unbranched.length === 0) {
      return;
    }
    const worktrees = await this.worktrees.forTasks(
      unbranched.map((task) => task.id),
    );
    const at = this.clock.now();
    const restored = unbranched.filter((task) => {
      const branch = worktrees.get(task.id)?.branch ?? null;
      if (branch === null) {
        return false;
      }
      task.onBranch(branch, at);
      return true;
    });
    if (restored.length > 0) {
      await this.tasks.save(restored);
    }
  }

  private async everyTask(): Promise<TaskAggregate[]> {
    const [live, archived] = await Promise.all([
      this.tasks.findAll(),
      this.tasks.findArchived(),
    ]);
    return [...live, ...archived];
  }
}
