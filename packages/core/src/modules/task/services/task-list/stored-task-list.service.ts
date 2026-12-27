import type { EventBus } from "@nestjs/cqrs";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type { ClockService } from "@repo/core/modules/clock/clock.service";
import type { FlowService } from "@repo/core/modules/flow/flow.service";
import type { PreferenceService } from "@repo/core/modules/preference/preference.service";
import type { SessionService } from "@repo/core/modules/session/session.service";
import type { PickedUpTaskRepositoryPort } from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository.port";
import type { TaskRepositoryPort } from "@repo/core/modules/task/database/task/task.repository.port";
import type {
  MemberTaskState,
  PickedUpTaskAggregate,
} from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import type { TaskOrderDomainService } from "@repo/core/modules/task/domain/services/task-order/task-order.domain-service";
import { TaskRelaunchAskedEvent } from "@repo/core/modules/task/domain/task/task-relaunch-asked.event";
import { TaskRestoredEvent } from "@repo/core/modules/task/domain/task/task-restored.event";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import {
  TaskAggregate,
  type TaskArchive,
  type TaskRetitling,
} from "@repo/core/modules/task/domain/task/task.aggregate";
import {
  TaskMapper,
  type TaskSurroundings,
} from "@repo/core/modules/task/mappers/task.mapper";
import type { TaskResponseDto } from "@repo/core/modules/task/mappers/task.response.dto";
import type {
  ArchivedFlowConversation,
  ArchivedSession,
  ListArchivedResponseDto,
} from "@repo/core/modules/task/queries/list-archived/list-archived.response.dto";
import type {
  FlowConversationResponseDto,
  ListTasksResponseDto,
} from "@repo/core/modules/task/queries/list-tasks/list-tasks.response.dto";
import type {
  ArchivedRunSource,
  TaskListPort,
  TaskMove,
  TaskRename,
  TaskTurn,
} from "@repo/core/modules/task/services/task-list/task-list.port";
import type { TaskPickUpService } from "@repo/core/modules/task/services/task-pick-up/task-pick-up.service";
import type { PickUpInput } from "@repo/core/modules/task/services/task-pick-up/task-pick-up.types";
import {
  LEFT_WITHOUT_CHECKOUT,
  type WorktreeService,
  type WorktreeView,
} from "@repo/core/modules/worktree/worktree.service";

export class StoredTaskListService implements TaskListPort {
  readonly #mapper = new TaskMapper();
  readonly #turns = new KeyedQueue();
  readonly #writes = new KeyedQueue();
  readonly #unfinished = new Set<string>();
  #runsApart: ArchivedRunSource | null = null;

  public constructor(
    private readonly tasks: TaskRepositoryPort,
    private readonly worktrees: WorktreeService,
    private readonly sessions: SessionService,
    private readonly taskOrder: TaskOrderDomainService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly pickedUp: PickedUpTaskRepositoryPort,
    private readonly pickUps: TaskPickUpService,
    private readonly preferences: PreferenceService,
    private readonly flows: FlowService,
  ) {}

  public async list(): Promise<ListTasksResponseDto> {
    const [tasks, pickedUp, conversations] = await Promise.all([
      this.tasks.findAll(),
      this.pickedUp.findAll(),
      this.flows.conversations(),
    ]);
    const responses = await this.responsesOf(
      tasks,
      pickedUp.filter((task) => !task.isPutDown()),
    );
    const responseOf = new Map(responses.map((task) => [task.id, task]));
    const conversationIds = new Set(conversations.map(({ taskId }) => taskId));
    return {
      tasks: responses.filter(({ id }) => !conversationIds.has(id)),
      flowConversations: conversations.flatMap(
        ({ taskId, ...conversation }): FlowConversationResponseDto[] => {
          const task = responseOf.get(taskId) ?? null;
          return task === null ? [] : [{ ...conversation, task }];
        },
      ),
    };
  }

  private async responsesOf(
    tasks: readonly TaskAggregate[],
    pickedUp: readonly PickedUpTaskAggregate[] = [],
  ): Promise<TaskResponseDto[]> {
    const taskIds = [
      ...tasks.map((task) => task.id),
      ...pickedUp.map((task) => task.taskId),
    ];
    const [worktrees, sessions, attached] = await Promise.all([
      this.worktreesOf(taskIds),
      this.sessions.forTasks(taskIds),
      this.preferences.attachedOrganisations(),
    ]);
    const surroundingsOf = (
      taskId: string,
      orgId: string,
    ): TaskSurroundings => {
      const worktree = worktrees.get(taskId);
      if (worktree === undefined) {
        throw new Error(`no worktree view was given for task ${taskId}`);
      }
      return {
        orgId: TaskAggregate.spaceOf(orgId, attached),
        worktree,
        sessions: sessions.get(taskId) ?? [],
      };
    };
    return [
      ...tasks.map((task) =>
        this.#mapper.toResponse(task, surroundingsOf(task.id, task.orgId)),
      ),
      ...pickedUp.map((task) =>
        this.#mapper.toPickedUpResponse(
          task,
          surroundingsOf(task.taskId, task.orgId),
        ),
      ),
    ];
  }

  private async worktreesOf(
    taskIds: readonly string[],
  ): Promise<Map<string, WorktreeView>> {
    const views = await this.worktrees.forTasks(taskIds);
    const neverMade = [...views].filter(
      ([, { failure }]) => failure === "never-made",
    );
    if (neverMade.length > 0) {
      const conversationIds = new Set(
        (await this.flows.conversations()).map(({ taskId }) => taskId),
      );
      for (const [taskId] of neverMade) {
        if (conversationIds.has(taskId)) {
          views.set(taskId, LEFT_WITHOUT_CHECKOUT);
        }
      }
    }
    return views;
  }

  public listRunsApartWith(source: ArchivedRunSource): void {
    this.#runsApart = source;
  }

  public async archived(): Promise<ListArchivedResponseDto> {
    const [everyArchived, live, sessions, conversations] = await Promise.all([
      this.tasks.findArchived(),
      this.tasks.findAll(),
      this.sessions.archived(),
      this.flows.conversations(),
    ]);
    const apart = await this.#runsApart?.runsAmong(
      everyArchived.map(({ id }) => id),
    );
    const archived = everyArchived.filter(({ id }) => apart?.has(id) !== true);
    const archivedIds = archived.map((task) => task.id);
    const [counts, worktrees, flowNames] = await Promise.all([
      this.sessions.countsFor(archivedIds),
      this.worktrees.forTasks(archivedIds),
      this.flows.flowNamesOf(archivedIds),
    ]);
    const conversationOf = new Map(
      conversations.map((conversation) => [conversation.taskId, conversation]),
    );
    const liveById = new Map(
      live
        .filter(({ id }) => !conversationOf.has(id))
        .map((task) => [task.id, task]),
    );
    return {
      tasks: archived.flatMap((task) =>
        task.archivedAt === null || conversationOf.has(task.id)
          ? []
          : [
              {
                id: task.id,
                title: task.title,
                flowName: flowNames.get(task.id) ?? null,
                repoName: task.repoName,
                sessionCount: counts.get(task.id) ?? 0,
                documentCount: task.archivedDocuments,
                onCheckout: worktrees.get(task.id)?.kind === "checkout",
                archivedAt: task.archivedAt,
              },
            ],
      ),
      flowConversations: archived.flatMap(
        ({ id, repoName, archivedAt }): ArchivedFlowConversation[] => {
          const conversation = conversationOf.get(id) ?? null;
          return archivedAt === null || conversation === null
            ? []
            : [
                {
                  id,
                  flowId: conversation.flowId,
                  flowName: conversation.flowName,
                  request: conversation.request,
                  place: repoName,
                  archivedAt,
                },
              ];
        },
      ),
      sessions: sessions.flatMap((session): ArchivedSession[] => {
        const task = liveById.get(session.taskId);
        return task === undefined
          ? []
          : [
              {
                id: session.id,
                title: session.title,
                taskId: session.taskId,
                taskTitle: task.title,
                repoName: task.repoName,
                archivedAt: session.archivedAt,
              },
            ];
      }),
    };
  }

  public async move(move: TaskMove): Promise<void> {
    const live = await this.tasks.findAll();
    await this.#writes.runAll(
      live.map(({ id }) => id),
      () => this.applyMove(move),
    );
  }

  private async applyMove(move: TaskMove): Promise<void> {
    const tasks = await this.tasks.findAll();
    const positions = this.taskOrder.positions(
      tasks.map((task) => ({
        id: task.id,
        pinned: task.pinned,
        position: task.position,
      })),
      move,
    );
    const at = this.clock.now();
    const moved = tasks.filter((task) => positions.has(task.id));
    for (const task of moved) {
      task.moveTo(positions.get(task.id) ?? task.position, at);
    }
    await this.tasks.save(moved);
  }

  public async rename(rename: TaskRename): Promise<void> {
    await this.change(rename.taskId, (task, at) => {
      task.rename(rename.title, at);
      return true;
    });
  }

  public async retitle(
    taskId: string,
    retitling: TaskRetitling,
  ): Promise<void> {
    await this.change(taskId, (task, at) => task.retitle(retitling, at));
  }

  public async pin(taskId: string): Promise<void> {
    await this.change(taskId, (task, at) => task.pin(at));
  }

  public async unpin(taskId: string): Promise<void> {
    await this.change(taskId, (task, at) => task.unpin(at));
  }

  public archive(taskId: string, archive: TaskArchive): Promise<boolean> {
    return this.inTurn(taskId, async () => {
      const before = { on: false };
      const archived = await this.change(taskId, (task, at) => {
        before.on = task.state === "on";
        return task.archive(archive, at);
      });
      if (!archived) {
        return false;
      }
      try {
        await this.sessions.turnOffAll(taskId);
      } finally {
        if (before.on) {
          this.events.publish(new TaskStateChangedEvent(taskId, "off"));
        }
      }
      return true;
    });
  }

  public async isArchived(taskId: string): Promise<boolean> {
    return (await this.tasks.getById(taskId))?.isArchived() ?? false;
  }

  public restore(taskId: string): Promise<TaskResponseDto> {
    return this.inTurn(taskId, async () => {
      const restored = await this.#writes.run(taskId, async () => {
        const task = await this.tasks.getById(taskId);
        if (task === null) {
          throw new ArgumentInvalidException("no task has this id");
        }
        const at = this.clock.now();
        if (task.restore(at)) {
          const others = await this.tasks.findAll();
          task.moveTo(
            this.taskOrder.top(others.filter((other) => other.id !== taskId)),
            at,
          );
          await this.tasks.save(task);
          this.events.publish(new TaskRestoredEvent(taskId));
        }
        return task;
      });
      const [response] = await this.responsesOf([restored]);
      if (response === undefined) {
        throw new ArgumentInvalidException("no task has this id");
      }
      return response;
    });
  }

  public turn(turn: TaskTurn): Promise<boolean> {
    return this.inTurn(turn.taskId, () => this.applyTurn(turn));
  }

  public pickUp(input: PickUpInput): Promise<TaskResponseDto> {
    return this.inTurn(input.taskId, () => this.pickUps.pickUp(input));
  }

  public putDown(taskId: string): Promise<boolean> {
    return this.inTurn(taskId, () => this.pickUps.putDown(taskId));
  }

  public followMemberTask(
    taskId: string,
    state: MemberTaskState,
  ): Promise<void> {
    return this.inTurn(taskId, () =>
      this.pickUps.followMemberTask(taskId, state),
    );
  }

  public followMemberFolder(taskId: string, taskFolder: string): Promise<void> {
    return this.#turns.run(taskId, () =>
      this.pickUps.followFolder(taskId, taskFolder),
    );
  }

  public followMemberTitle(taskId: string, title: string): Promise<void> {
    return this.#turns.run(taskId, () => this.pickUps.retitle(taskId, title));
  }

  public async forgetPickedUp(orgId: string): Promise<void> {
    for (const taskId of await this.pickUps.idsIn(orgId)) {
      await this.inTurn(taskId, () => this.pickUps.forget(taskId));
    }
  }

  public keepBranch(
    taskId: string,
    branch: string,
  ): Promise<TaskAggregate | null> {
    return this.#writes.run(taskId, async () => {
      const task = await this.tasks.getById(taskId);
      if (task !== null) {
        task.onBranch(branch, this.clock.now());
        await this.tasks.save(task);
      }
      return task;
    });
  }

  public turnOffLeftOn(taskIds: readonly string[]): Promise<void> {
    return this.#turns.runAll(taskIds, () =>
      this.#writes.runAll(taskIds, () => this.keptOff(taskIds)),
    );
  }

  public finishTurnOff(taskId: string): Promise<void> {
    return this.inTurn(taskId, () => Promise.resolve());
  }

  public async turnOnUnfinished(): Promise<void> {
    const taskIds = [...this.#unfinished];
    this.#unfinished.clear();
    if (taskIds.length === 0) {
      return;
    }
    const turned = this.#writes.runAll(taskIds, () => this.keptOn(taskIds));
    await Promise.all(
      taskIds.map((taskId) => this.#turns.run(taskId, () => turned)),
    );
  }

  private async keptOn(taskIds: readonly string[]): Promise<void> {
    await this.tasks.turnTogether(taskIds, {
      state: "on",
      at: this.clock.now(),
    });
    await this.pickedUp.turnTogether(taskIds, "on");
  }

  private async keptOff(taskIds: readonly string[]): Promise<void> {
    const own = await this.tasks.turnTogether(taskIds, {
      state: "off",
      at: this.clock.now(),
    });
    for (const { id } of own) {
      this.#unfinished.add(id);
    }
    const others = taskIds.filter((id) => !this.#unfinished.has(id));
    if (others.length === 0) {
      return;
    }
    for (const { id } of await this.pickedUp.turnTogether(others, "off")) {
      this.#unfinished.add(id);
    }
  }

  private inTurn<Result>(
    taskId: string,
    work: () => Promise<Result>,
  ): Promise<Result> {
    return this.#turns.run(taskId, () => {
      if (this.#unfinished.delete(taskId)) {
        this.events.publish(new TaskStateChangedEvent(taskId, "off"));
      }
      return work();
    });
  }

  private async applyTurn(turn: TaskTurn): Promise<boolean> {
    const pickedUp = await this.pickUps.isPickedUp(turn.taskId);
    const turned = pickedUp
      ? await this.pickUps.turn(turn)
      : await this.change(turn.taskId, (task, at) => task.turn(turn.state, at));
    if (!turned) {
      if (
        turn.state === "on" &&
        (!pickedUp || (await this.pickUps.relaunches(turn.taskId)))
      ) {
        this.events.publish(new TaskRelaunchAskedEvent(turn.taskId));
      }
      return false;
    }
    try {
      if (turn.state === "off") {
        await this.sessions.turnOffAll(turn.taskId);
      }
    } finally {
      this.events.publish(new TaskStateChangedEvent(turn.taskId, turn.state));
    }
    return true;
  }

  public async applyRemote(tasks: readonly TaskAggregate[]): Promise<void> {
    await Promise.all(
      tasks.map((task) =>
        this.#writes.run(task.id, () => this.tasks.applyRemote([task])),
      ),
    );
  }

  private change(
    taskId: string,
    write: (task: TaskAggregate, at: Date) => boolean,
  ): Promise<boolean> {
    return this.#writes.run(taskId, async () => {
      const task = await this.tasks.getById(taskId);
      if (task === null) {
        throw new ArgumentInvalidException("no task has this id");
      }
      if (!write(task, this.clock.now())) {
        return false;
      }
      await this.tasks.save(task);
      return true;
    });
  }
}
