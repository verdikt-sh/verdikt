import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  LABEL_SET_REPOSITORY,
  type LabelSetRepositoryPort,
} from "@repo/core/modules/label/database/label-set/label-set.repository.port";
import { LabelSetAggregate } from "@repo/core/modules/label/domain/label-set/label-set.aggregate";
import { LabelNotYoursException } from "@repo/core/modules/label/domain/label-set/label-set.exceptions";
import type { LabelChange } from "@repo/core/modules/label/domain/label-set/label-set.types";
import { LabelAccessService } from "@repo/core/modules/label/services/label-access/label-access.service";
import { LabelTaskService } from "@repo/core/modules/label/services/label-task/label-task.service";
import { LabelWatchService } from "@repo/core/modules/label/services/label-watch/label-watch.service";
import { TaskService } from "@repo/core/modules/task/task.service";

export interface MemberTasksForgotten {
  orgId: string;
  taskIds: ReadonlySet<string>;
}

export interface SetLabelsInput extends LabelChange {
  taskId: string;
}

@Injectable()
export class LabelEditService {
  private readonly turns = new KeyedQueue();

  public constructor(
    @Inject(LABEL_SET_REPOSITORY)
    private readonly sets: LabelSetRepositoryPort,
    private readonly access: LabelAccessService,
    private readonly tasks: TaskService,
    private readonly labelled: LabelTaskService,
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
      const at = this.clock.now();
      const labels =
        (await this.sets.getById(taskId)) ??
        LabelSetAggregate.empty({ taskId, orgId: task.orgId, at });
      const moved = labels.follow(task);
      if (labels.changeByHand({ ...change, by: me, at }) || moved) {
        await this.sets.save(labels);
        this.watch.changed();
      }
    });
  }

  public follow(taskIds: readonly string[]): Promise<void> {
    return this.turns.runAll(taskIds, async () => {
      const [sets, owners] = await Promise.all([
        this.sets.findByIds(taskIds),
        this.tasks.factsOf(taskIds),
      ]);
      const moved = sets.filter((labels) => {
        const task = owners.get(labels.taskId);
        return task !== undefined && labels.follow(task);
      });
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
      const mine = sets.filter((labels) => {
        const task = owners.get(labels.taskId);
        return task !== undefined && labels.follow(task);
      });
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
}
