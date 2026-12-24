import { Injectable } from "@nestjs/common";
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
      return;
    }
    if (!run.isPaused() || run.status === "running") {
      await this.tasks.turnOn(run.taskId);
    }
  }
}
