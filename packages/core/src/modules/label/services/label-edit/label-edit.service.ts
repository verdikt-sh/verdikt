import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  LABEL_NAMES_REPOSITORY,
  type LabelNamesRepositoryPort,
} from "@repo/core/modules/label/database/label-names/label-names.repository.port";
import {
  LABEL_SET_REPOSITORY,
  type LabelSetRepositoryPort,
} from "@repo/core/modules/label/database/label-set/label-set.repository.port";
import { LabelNamesAggregate } from "@repo/core/modules/label/domain/label-names/label-names.aggregate";
import { LabelSetAggregate } from "@repo/core/modules/label/domain/label-set/label-set.aggregate";
import { LabelNotYoursException } from "@repo/core/modules/label/domain/label-set/label-set.exceptions";
import type {
  LabelAuthor,
  LabelChange,
  LabelledTaskRow,
  LabelWriter,
} from "@repo/core/modules/label/domain/label-set/label-set.types";
import { LabelAccessService } from "@repo/core/modules/label/services/label-access/label-access.service";
import { TaskLabelOutboxService } from "@repo/core/modules/label/services/label-outbox/task-label-outbox.service";
import { LabelTaskService } from "@repo/core/modules/label/services/label-task/label-task.service";
import { LabelWatchService } from "@repo/core/modules/label/services/label-watch/label-watch.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import type { Label } from "@repo/sdk/label";

export interface MemberTasksForgotten {
  orgId: string;
  taskIds: ReadonlySet<string>;
}

export interface ReceivedTaskLabels {
  orgId: string;
  tasks: readonly LabelledTaskRow[];
  resending: boolean;
}

export interface SetLabelsInput extends LabelChange {
  taskId: string;
  author: LabelAuthor;
}

interface OpenedLabelSet {
  labels: LabelSetAggregate;
  names: LabelNamesAggregate;
  moved: boolean;
  at: Date;
}

@Injectable()
export class LabelEditService {
  private readonly turns = new KeyedQueue();

  public constructor(
    @Inject(LABEL_SET_REPOSITORY)
    private readonly sets: LabelSetRepositoryPort,
    @Inject(LABEL_NAMES_REPOSITORY)
    private readonly names: LabelNamesRepositoryPort,
    private readonly access: LabelAccessService,
    private readonly tasks: TaskService,
    private readonly labelled: LabelTaskService,
    private readonly outbox: TaskLabelOutboxService,
    private readonly watch: LabelWatchService,
    private readonly clock: ClockService,
  ) {}

  public set({ taskId, ...change }: SetLabelsInput): Promise<Label[]> {
    return this.turns.run(taskId, async () => {
      const task = await this.labelled.taskOf(taskId);
      if (task === null) {
        throw new ArgumentInvalidException("no task has this id");
      }
      const { me, edits } = await this.access.rightsIn(task.orgId);
      if (!edits(task)) {
        throw new LabelNotYoursException("this task is not yours to label");
      }
      const { labels, names, moved, at } = await this.openedSet(taskId, task);
      const before = names.shown(labels.labels);
      const changed = labels.change({
        ...change,
        by: task.mine ? task.owner : me,
        at,
        names,
      });
      if (changed || moved) {
        await this.sets.save(labels);
        this.watch.changed();
      }
      const now = new Map(
        names.shown(labels.labels).map(({ key, value }) => [key, value]),
      );
      return before.flatMap(({ key, value }) =>
        now.has(key) && now.get(key) !== value ? [{ key, value }] : [],
      );
    });
  }

  public follow(taskIds: readonly string[]): Promise<void> {
    return this.turns.runAll(taskIds, async () => {
      const [sets, owners] = await Promise.all([
        this.sets.findByIds(taskIds),
        this.tasks.factsOf(taskIds),
      ]);
      const moved = await this.following(sets, owners);
      if (moved.length > 0) {
        await this.sets.save(moved);
        this.watch.changed();
      }
    });
  }

  public async leaveOrganisation(orgId: string): Promise<void> {
    const leaving = await this.sets.findByOrganisation(orgId);
    if (leaving.length === 0) {
      return;
    }
    const taskIds = leaving.map(({ taskId }) => taskId);
    await this.turns.runAll(taskIds, async () => {
      const [sets, owners] = await Promise.all([
        this.sets.findByOrganisation(orgId),
        this.tasks.factsOf(taskIds),
      ]);
      const mine = await this.following(sets, owners);
      await this.sets.leaveOrganisation(orgId, mine);
      this.watch.changed();
    });
  }

  public async forgetMemberTasks({
    orgId,
    taskIds,
  }: MemberTasksForgotten): Promise<void> {
    if (taskIds.size === 0) {
      return;
    }
    const asked = [...taskIds];
    await this.turns.runAll(asked, async () => {
      const facts = await this.tasks.factsOf(asked);
      const theirs = asked.filter((taskId) => facts.get(taskId)?.mine !== true);
      if (await this.sets.deleteOfTasks(orgId, theirs)) {
        this.watch.changed();
      }
    });
  }

  public async receive({
    orgId,
    tasks,
    resending,
  }: ReceivedTaskLabels): Promise<void> {
    if (tasks.length === 0) {
      return;
    }
    const taskIds = tasks.map(({ taskId }) => taskId);
    await this.turns.runAll(taskIds, async () => {
      if (resending) {
        await this.outbox.dropHeld(orgId, tasks);
      }
      const [sets, facts, waiting] = await Promise.all([
        this.sets.findByIds(taskIds),
        this.tasks.factsOf(taskIds),
        this.outbox.waitingKeys(orgId, taskIds),
      ]);
      const held = new Map(sets.map((labels) => [labels.taskId, labels]));
      const at = this.clock.now();
      const received = tasks.flatMap(({ taskId, labels }) => {
        const task = facts.get(taskId);
        const known = held.get(taskId);
        const isMovingHere =
          task?.mine === true &&
          (task.orgId !== orgId ||
            (known !== undefined && known.orgId !== orgId));
        if (isMovingHere) {
          return [];
        }
        const set = known ?? LabelSetAggregate.empty({ taskId, orgId, at });
        return set.receive(
          { orgId, labels },
          { waiting: waiting.get(taskId) ?? new Set(), at },
        )
          ? [set]
          : [];
      });
      if (received.length > 0) {
        await this.sets.saveReceived(received);
        this.watch.changed();
      }
    });
  }

  private async openedSet(
    taskId: string,
    { orgId, owner }: LabelWriter,
  ): Promise<OpenedLabelSet> {
    const at = this.clock.now();
    const labels =
      (await this.sets.getById(taskId)) ??
      LabelSetAggregate.empty({ taskId, orgId, at });
    const names = LabelNamesAggregate.lookup(
      await this.names.findByIds([labels.orgId, orgId]),
    );
    const moved = labels.follow({
      orgId,
      owner,
      left: names(labels.orgId),
      reached: names(orgId),
    });
    return { labels, names: names(orgId), moved, at };
  }

  private async following(
    sets: readonly LabelSetAggregate[],
    owners: ReadonlyMap<string, LabelWriter>,
  ): Promise<LabelSetAggregate[]> {
    const names = LabelNamesAggregate.lookup(
      await this.names.findByIds([
        ...sets.map(({ orgId }) => orgId),
        ...[...owners.values()].map(({ orgId }) => orgId),
      ]),
    );
    return sets.filter((labels) => {
      const task = owners.get(labels.taskId);
      return (
        task !== undefined &&
        labels.follow({
          orgId: task.orgId,
          owner: task.owner,
          left: names(labels.orgId),
          reached: names(task.orgId),
        })
      );
    });
  }
}
