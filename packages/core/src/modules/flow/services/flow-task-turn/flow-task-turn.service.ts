import { Injectable } from "@nestjs/common";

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

  public turnOn(taskId: string): Promise<void> {
    return this.tasks.turnOn(taskId);
  }
}
