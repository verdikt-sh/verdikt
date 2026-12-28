import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  COST_ENTRY_REPOSITORY,
  type CostEntryRepositoryPort,
} from "@repo/core/modules/cost/database/cost-entry/cost-entry.repository.port";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import type {
  CostOwner,
  CostSpace,
} from "@repo/core/modules/cost/domain/cost-place/cost-place.types";
import { CostCountingDomainService } from "@repo/core/modules/cost/domain/services/cost-counting/cost-counting.domain-service";
import { CostWatchService } from "@repo/core/modules/cost/services/cost-watch/cost-watch.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { TaskService } from "@repo/core/modules/task/task.service";

export interface TaskCosts {
  owner: CostOwner;
  countedSince: Date;
}

@Injectable()
export class CostOwnerService {
  public constructor(
    @Inject(COST_ENTRY_REPOSITORY)
    private readonly costs: CostEntryRepositoryPort,
    @Inject(COST_DB) private readonly db: CostDb,
    private readonly counting: CostCountingDomainService,
    private readonly tasks: TaskService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
    private readonly changes: CostWatchService,
  ) {}

  public async costsOf(
    taskIds: readonly string[],
  ): Promise<Map<string, TaskCosts>> {
    const owners = await this.ownersOf(taskIds);
    const spaces = await this.spaces();
    const now = this.clock.now();
    return new Map(
      [...owners].map(([taskId, owner]) => [
        taskId,
        {
          owner,
          countedSince: this.counting.countedSince(owner.orgId, {
            spaces,
            now,
          }),
        },
      ]),
    );
  }

  public async followTask(taskId: string): Promise<void> {
    const owner = (await this.ownersOf([taskId])).get(taskId) ?? null;
    if (owner !== null) {
      await this.costs.moveTask(taskId, owner);
      this.changes.counted();
    }
  }

  public async followForgotten(
    orgId: string,
    taskIds: readonly string[],
  ): Promise<void> {
    if (taskIds.length === 0) {
      return;
    }
    const here = await this.tasks.factsOf(taskIds);
    await this.costs.takeBack({
      orgId,
      taskIds: taskIds.filter((taskId) => !here.has(taskId)),
      to: await this.meIn(null),
    });
  }

  public async strayTasks(): Promise<string[]> {
    const counted = await this.db
      .selectFrom("cost_place")
      .select(["task_id", "org_id", "member_id"])
      .where("received", "=", false)
      .union(
        this.db
          .selectFrom("cost_gap")
          .select(["task_id", "org_id", "member_id"])
          .where("received", "=", false),
      )
      .execute();
    if (counted.length === 0) {
      return [];
    }
    const owners = new Map(
      (await this.tasks.owners()).map((task) => [task.taskId, task]),
    );
    return counted.flatMap(({ task_id, org_id, member_id }) => {
      const own = owners.get(task_id) ?? null;
      return own === null || (own.orgId === org_id && own.owner === member_id)
        ? []
        : [task_id];
    });
  }

  public async leaveOrganisation(orgId: string): Promise<void> {
    await this.costs.leaveOrganisation(orgId, await this.meIn(null));
    this.changes.counted();
  }

  private async ownersOf(
    taskIds: readonly string[],
  ): Promise<Map<string, CostOwner>> {
    const facts = await this.tasks.factsOf(taskIds);
    const mine = new Map<string | null, CostOwner>();
    const owners = new Map<string, CostOwner>();
    for (const taskId of new Set(taskIds)) {
      const task = facts.get(taskId) ?? null;
      const orgId = task?.orgId ?? null;
      if (task?.mine === true) {
        owners.set(taskId, { orgId: task.orgId, memberId: task.owner });
      } else {
        const me = mine.get(orgId) ?? (await this.meIn(orgId));
        mine.set(orgId, me);
        owners.set(taskId, me);
      }
    }
    return owners;
  }

  private async meIn(orgId: string | null): Promise<CostOwner> {
    const me = await this.preferences.writeIdentity(this.clock.now(), orgId);
    return { orgId: me.orgId, memberId: me.owner };
  }

  private async spaces(): Promise<CostSpace[]> {
    const rows = await this.db.selectFrom("cost_space").selectAll().execute();
    return rows.map(({ org_id, counted_since }) => ({
      orgId: org_id,
      countedSince: counted_since,
    }));
  }
}
