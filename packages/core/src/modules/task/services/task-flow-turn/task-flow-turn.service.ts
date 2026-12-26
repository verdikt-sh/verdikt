import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import {
  SessionMemberTaskGoneException,
  SessionTaskArchivedException,
  SessionTaskPutDownException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import {
  TASK_LIST,
  type TaskListPort,
} from "@repo/core/modules/task/services/task-list/task-list.port";
import { TaskPickUpService } from "@repo/core/modules/task/services/task-pick-up/task-pick-up.service";
import { TaskService } from "@repo/core/modules/task/task.service";

@Injectable()
export class TaskFlowTurnService implements OnModuleInit {
  public constructor(
    @Inject(TASK_LIST) private readonly list: TaskListPort,
    private readonly tasks: TaskService,
    private readonly pickUps: TaskPickUpService,
    private readonly flows: FlowService,
  ) {}

  public onModuleInit(): void {
    this.flows.turnTasksWith({
      turnOn: (taskId) => this.turnOn(taskId),
      isOn: (taskId) => this.isOn(taskId),
      isArchived: (taskId) => this.list.isArchived(taskId),
    });
  }

  private async turnOn(taskId: string): Promise<void> {
    if (await this.isOn(taskId)) {
      return;
    }
    const lock = await this.pickUps.lockOf(taskId);
    if (lock.kind === "refused") {
      throw lock.reason === "put-down"
        ? new SessionTaskPutDownException("the task is put down", {
            metadata: { taskId },
          })
        : new SessionMemberTaskGoneException(
            `its member's task is ${lock.reason}`,
            { metadata: { taskId } },
          );
    }
    const turned =
      !(await this.list.isArchived(taskId)) &&
      (await this.list.turn({ taskId, state: "on" }));
    if (!turned && !(await this.isOn(taskId))) {
      throw new SessionTaskArchivedException("the task is archived", {
        metadata: { taskId },
      });
    }
  }

  private async isOn(taskId: string): Promise<boolean> {
    return (await this.tasks.stateOf(taskId)) === "on";
  }
}
