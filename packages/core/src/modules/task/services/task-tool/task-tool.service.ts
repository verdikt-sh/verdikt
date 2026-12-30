import { Injectable, type OnModuleInit } from "@nestjs/common";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@Injectable()
export class TaskToolService implements OnModuleInit {
  public constructor(
    private readonly tasks: TaskService,
    private readonly tools: ToolService,
    private readonly flows: FlowService,
    private readonly servers: ServerService,
    private readonly preferences: PreferenceService,
  ) {}

  public onModuleInit(): void {
    this.tools.tellTasksWith({
      isOn: async (taskId) => (await this.tasks.stateOf(taskId)) === "on",
      isArchived: (taskId) => this.tasks.isArchived(taskId),
      startedAt: (taskId) => this.tasks.createdAtOf(taskId),
    });
    this.tools.tellSpacesWith({
      shown: () => this.servers.shownOrganisation(),
      orgOf: async (taskId) =>
        (await this.tasks.ownerOf(taskId))?.orgId ?? null,
      spacesOf: async (orgIds) => {
        const attached = await this.preferences.attachedOrganisations();
        return new Map(
          orgIds.map((orgId) => [orgId, this.tasks.spaceOf(orgId, attached)]),
        );
      },
    });
    this.tools.tellConversationsWith((taskId) =>
      this.flows.toolOfConversation(taskId),
    );
  }
}
