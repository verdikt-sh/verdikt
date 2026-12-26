import { Inject, Injectable } from "@nestjs/common";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { LeftConflict } from "@repo/core/modules/flow/domain/flow/merge.types";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowRunStopService } from "@repo/core/modules/flow/services/flow-run-stop/flow-run-stop.service";

export interface TaskLeftConflict extends LeftConflict {
  runId: string;
  latest: boolean;
}

export interface LeftConflictInput {
  taskId: string;
  runId: string | null;
}

@Injectable()
export class FlowLeftConflictService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly queue: FlowRunQueueService,
    private readonly stops: FlowRunStopService,
  ) {}

  public async ofTask(taskId: string): Promise<TaskLeftConflict[]> {
    const launched = await this.runs.ofTasks([taskId]);
    const last = launched.at(-1) ?? null;
    if (last === null) {
      return [];
    }
    const earlier = await this.familyOf(launched.slice(0, -1));
    const newest = await this.familyOf([last]);
    const nothingPlays = [...earlier, ...newest].every((run) => run.isOver());
    return [
      ...this.conflictsOf(newest, nothingPlays),
      ...this.conflictsOf(earlier, false),
    ];
  }

  public whileNothingPlays<T>(
    { taskId, runId }: LeftConflictInput,
    work: () => Promise<T>,
  ): Promise<T | null> {
    return this.queue.startsIn(taskId, async () => {
      if (!(await this.stops.clearedInTime())) {
        return null;
      }
      const alone = async (): Promise<T | null> => {
        const launched = await this.runs.ofTasks([taskId]);
        const family = await this.familyOf(launched);
        return family.every((run) => run.isOver()) ? work() : null;
      };
      return runId === null ? alone() : this.queue.queued(runId, alone);
    });
  }

  private conflictsOf(
    runs: readonly FlowRunAggregate[],
    latest: boolean,
  ): TaskLeftConflict[] {
    return runs
      .toReversed()
      .flatMap((run) =>
        run
          .leftConflicts()
          .map((conflict) => ({ ...conflict, runId: run.id, latest })),
      );
  }

  private async familyOf(
    launched: readonly FlowRunAggregate[],
  ): Promise<FlowRunAggregate[]> {
    const family = [...launched];
    let parents = family;
    while (parents.length > 0) {
      parents = await this.runs.childrenOf(parents.map(({ id }) => id));
      family.push(...parents);
    }
    return family;
  }
}
