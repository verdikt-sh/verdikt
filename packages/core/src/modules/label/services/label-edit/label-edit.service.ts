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
  LabelChange,
  LabelledTaskRow,
  LabelSource,
  LabelWriter,
} from "@repo/core/modules/label/domain/label-set/label-set.types";
import { LabelAccessService } from "@repo/core/modules/label/services/label-access/label-access.service";
import {
  type KeepFoundInput,
  LabelFoundService,
} from "@repo/core/modules/label/services/label-found/label-found.service";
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
}

export interface SetLabelsInput extends LabelChange {
  taskId: string;
}

export interface FillLabelsInput extends LabelSource {
  taskId: string;
  again: boolean;
  labels: readonly Label[];
}

export interface FilledTaskLabels {
  filled: Label[];
  kept: Label[];
}

export interface DismissFoundInput {
  taskId: string;
  key: string;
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
    private readonly found: LabelFoundService,
    private readonly outbox: TaskLabelOutboxService,
    private readonly watch: LabelWatchService,
    private readonly clock: ClockService,
  ) {}

  public set({ taskId, ...change }: SetLabelsInput): Promise<void> {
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
      const changed = labels.changeByHand({
        ...change,
        by: task.mine ? task.owner : me,
        at,
        names,
      });
      await this.found.forget(
        {
          taskId,
          keys: [...change.set.map(({ key }) => key), ...change.remove],
        },
        names,
      );
      if (changed || moved) {
        await this.sets.save(labels);
        this.watch.changed();
      }
    });
  }

  public fillIn({
    taskId,
    labels: asked,
    again,
    ...source
  }: FillLabelsInput): Promise<FilledTaskLabels> {
    return this.turns.run(taskId, async () => {
      const result: FilledTaskLabels = { filled: [], kept: [] };
      const task = await this.labelled.taskOf(taskId);
      if (task === null) {
        return result;
      }
      const { me, edits } = await this.access.rightsIn(task.orgId);
      if (!edits(task)) {
        return result;
      }
      const { labels, names, moved, at } = await this.openedSet(taskId, task);
      const by = task.mine ? task.owner : me;
      let changed = moved;
      for (const label of asked) {
        const fill = labels.fillIn({ label, again, ...source, by, at, names });
        changed ||= fill.kind === "filled";
        if (fill.kind === "removed") {
          continue;
        }
        if (fill.kind !== "kept") {
          result.filled.push(label);
          await this.found.forget({ taskId, keys: [label.key] }, names);
          continue;
        }
        result.kept.push(fill.label);
        if (source.origin !== "agent") {
          await this.found.keep({ taskId, label, ...source, at });
        }
      }
      if (changed) {
        await this.sets.save(labels);
      }
      this.watch.changed();
      return result;
    });
  }

  public dismissFound({ taskId, key }: DismissFoundInput): Promise<void> {
    return this.turns.run(taskId, async () => {
      const task = await this.labelled.taskOf(taskId);
      if (task === null) {
        return;
      }
      const { edits } = await this.access.rightsIn(task.orgId);
      if (!edits(task)) {
        throw new LabelNotYoursException("this task is not yours to label");
      }
      const { names } = await this.openedSet(taskId, task);
      await this.found.forget({ taskId, keys: [key] }, names);
      this.watch.changed();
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

  public async receive({ orgId, tasks }: ReceivedTaskLabels): Promise<void> {
    if (tasks.length === 0) {
      return;
    }
    const taskIds = tasks.map(({ taskId }) => taskId);
    await this.turns.runAll(taskIds, async () => {
      const [sets, facts, waiting] = await Promise.all([
        this.sets.findByIds(taskIds),
        this.tasks.factsOf(taskIds),
        this.outbox.waitingKeys(orgId, taskIds),
      ]);
      const held = new Map(sets.map((labels) => [labels.taskId, labels]));
      const at = this.clock.now();
      const refusedFills: KeepFoundInput[] = [];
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
        refusedFills.push(
          ...set
            .fillsReplacedBy(labels, this.outbox.answeredFills(taskId))
            .map((fill) => ({ taskId, ...fill, at })),
        );
        return set.receive(
          { orgId, labels },
          { waiting: waiting.get(taskId) ?? new Set(), at },
        )
          ? [set]
          : [];
      });
      if (received.length > 0) {
        await this.sets.saveReceived(received);
        for (const fill of refusedFills) {
          await this.found.keep(fill);
        }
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
