import { Inject, Injectable } from "@nestjs/common";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowWorktreeNotBackException } from "@repo/core/modules/flow/domain/flow-run/flow-run.exceptions";

export interface FlowTasks {
  turnOn(taskId: string): Promise<void>;
  isOn(taskId: string): Promise<boolean>;
  isArchived(taskId: string): Promise<boolean>;
}

export type ComingBack = (taskId: string) => Promise<boolean>;

export type FlowTaskSpaces = (
  taskIds: readonly string[],
  space: string | null,
) => Promise<ReadonlySet<string>>;

const ALL_PERSONAL: FlowTaskSpaces = (taskIds, space) =>
  Promise.resolve(new Set(space === null ? taskIds : []));

const ALWAYS_ON: FlowTasks = {
  turnOn: () => Promise.resolve(),
  isOn: () => Promise.resolve(true),
  isArchived: () => Promise.resolve(false),
};

@Injectable()
export class FlowTaskTurnService {
  private tasks: FlowTasks = ALWAYS_ON;
  private comingBack: ComingBack = () => Promise.resolve(false);
  private spaces: FlowTaskSpaces = ALL_PERSONAL;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
  ) {}

  public turnTasksWith(tasks: FlowTasks): void {
    this.tasks = tasks;
  }

  public waitsForTasksWith(comingBack: ComingBack): void {
    this.comingBack = comingBack;
  }

  public placeTasksWith(spaces: FlowTaskSpaces): void {
    this.spaces = spaces;
  }

  public inSpace(
    taskIds: readonly string[],
    space: string | null,
  ): Promise<ReadonlySet<string>> {
    return this.spaces(taskIds, space);
  }

  public async isAway(taskId: string): Promise<boolean> {
    return (
      (await this.tasks.isArchived(taskId)) || (await this.comingBack(taskId))
    );
  }

  public isOn(taskId: string): Promise<boolean> {
    return this.tasks.isOn(taskId);
  }

  public async turnOn(taskId: string): Promise<void> {
    this.refuseIf(await this.comingBack(taskId), taskId);
    await this.tasks.turnOn(taskId);
  }

  public async turnedOnFor(run: FlowRunAggregate): Promise<void> {
    if (!run.isOver() && (!run.isPaused() || run.status === "running")) {
      await this.turnOn(run.taskId);
      return;
    }
    await this.refuseWhileAway(run.taskId);
    if (run.isOver()) {
      await this.turnedOnAbove(run);
    }
  }

  public async refuseWhileAway(taskId: string): Promise<void> {
    this.refuseIf(await this.isAway(taskId), taskId);
  }

  private refuseIf(away: boolean, taskId: string): void {
    if (away) {
      throw new FlowWorktreeNotBackException(
        "the worktree of this task is not back yet",
        { metadata: { taskId } },
      );
    }
  }

  private async turnedOnAbove(run: FlowRunAggregate): Promise<void> {
    const parent = run.parent();
    const above =
      parent === null ? null : await this.runs.getById(parent.runId);
    if (above !== null && !above.isPaused()) {
      await this.turnedOnFor(above);
    }
  }
}
