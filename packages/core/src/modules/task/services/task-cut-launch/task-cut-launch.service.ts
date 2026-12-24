import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  PICKED_UP_TASK_REPOSITORY,
  type PickedUpTaskRepositoryPort,
} from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository.port";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@Injectable()
export class TaskCutLaunchService implements OnModuleInit {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(TASK_REPOSITORY) private readonly tasks: TaskRepositoryPort,
    @Inject(PICKED_UP_TASK_REPOSITORY)
    private readonly pickedUp: PickedUpTaskRepositoryPort,
    private readonly sessions: SessionService,
    private readonly flows: FlowService,
    private readonly worktrees: WorktreeService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "task" });
  }

  public async onModuleInit(): Promise<void> {
    try {
      const [prompted, running, conversations] = await Promise.all([
        this.sessions.unstartedTaskIds(),
        this.flows.unfinishedTaskIds(),
        this.flows.conversations(),
      ]);
      const conversationIds = new Set(
        conversations.map(({ taskId }) => taskId),
      );
      const taskIds = [...new Set([...prompted, ...running])];
      const worktrees = await this.worktrees.forTasks(taskIds);
      for (const taskId of taskIds) {
        await this.cleaned(taskId, {
          neverMade:
            !conversationIds.has(taskId) &&
            worktrees.get(taskId)?.failure === "never-made",
          unstarted: prompted.includes(taskId),
        });
      }
    } catch (error) {
      this.logger.error("the launches a stopped app cut stay recorded", {
        err: error,
      });
    }
  }

  private async cleaned(
    taskId: string,
    { neverMade, unstarted }: { neverMade: boolean; unstarted: boolean },
  ): Promise<void> {
    const task = await this.tasks.getById(taskId);
    if (task !== null) {
      if (neverMade && !task.isArchived()) {
        this.worktrees.cutBeforeMaking(taskId);
      }
      return;
    }
    if ((await this.pickedUp.getById(taskId)) !== null) {
      return;
    }
    if (neverMade) {
      await this.flows.forgetRunsOf(taskId);
    }
    if (unstarted) {
      await this.sessions.forgetUnstarted(taskId);
    }
  }
}
