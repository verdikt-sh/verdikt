import { Inject, Injectable } from "@nestjs/common";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";

export interface FlowTasks {
  turnOn(taskId: string): Promise<void>;
  isOn(taskId: string): Promise<boolean>;
}

const ALWAYS_ON: FlowTasks = {
  turnOn: () => Promise.resolve(),
  isOn: () => Promise.resolve(true),
};

@Injectable()
export class FlowTaskTurnService {
  private tasks: FlowTasks = ALWAYS_ON;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
  ) {}

  public turnTasksWith(tasks: FlowTasks): void {
    this.tasks = tasks;
  }

  public isOn(taskId: string): Promise<boolean> {
    return this.tasks.isOn(taskId);
  }

  public turnOn(taskId: string): Promise<void> {
    return this.tasks.turnOn(taskId);
  }

  public async turnedOnFor(run: FlowRunAggregate): Promise<void> {
    if (run.isOver()) {
      await this.turnedOnAbove(run);
      return;
    }
    if (!run.isPaused() || run.status === "running") {
      await this.tasks.turnOn(run.taskId);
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
