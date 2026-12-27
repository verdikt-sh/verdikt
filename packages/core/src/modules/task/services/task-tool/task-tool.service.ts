import { Injectable, type OnModuleInit } from "@nestjs/common";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@Injectable()
export class TaskToolService implements OnModuleInit {
  public constructor(
    private readonly tasks: TaskService,
    private readonly tools: ToolService,
    private readonly flows: FlowService,
  ) {}

  public onModuleInit(): void {
    this.tools.tellTasksWith({
      isOn: async (taskId) => (await this.tasks.stateOf(taskId)) === "on",
      isArchived: (taskId) => this.tasks.isArchived(taskId),
      startedAt: (taskId) => this.tasks.createdAtOf(taskId),
    });
    this.tools.tellConversationsWith((taskId) =>
      this.flows.toolOfConversation(taskId),
    );
  }
}
