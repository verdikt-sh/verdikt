import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";

export interface FlowTasks {
  turnOn(taskId: string): Promise<void>;
}

const ALWAYS_ON: FlowTasks = {
  turnOn: () => Promise.resolve(),
};

@Injectable()
export class FlowTaskTurnService {
  private tasks: FlowTasks = ALWAYS_ON;

  public turnTasksWith(tasks: FlowTasks): void {
    this.tasks = tasks;
  }

  public async turnedOnFor(run: FlowRunAggregate): Promise<void> {
    if (run.isOver()) {
      return;
    }
    if (!run.isPaused() || run.status === "running") {
      await this.tasks.turnOn(run.taskId);
    }
  }
}
