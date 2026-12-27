import { Injectable } from "@nestjs/common";
import type { ToolRef } from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import {
  type HeldTool,
  ToolHoldService,
} from "@repo/core/modules/tool/services/tool-hold/tool-hold.service";
import { ToolTaskService } from "@repo/core/modules/tool/services/tool-task/tool-task.service";

export type ToolOfConversation = (taskId: string) => Promise<ToolRef | null>;

export interface BesideConversationInput extends ToolRef {
  conversationId?: string | null;
}

@Injectable()
export class ToolConversationService {
  private toolOf: ToolOfConversation = () => Promise.resolve(null);

  public constructor(
    private readonly holds: ToolHoldService,
    private readonly tasks: ToolTaskService,
  ) {}

  public tellConversationsWith(toolOf: ToolOfConversation): void {
    this.toolOf = toolOf;
  }

  public async hold(
    { conversationId = null, ...ref }: BesideConversationInput,
    tool: HeldTool,
  ): Promise<void> {
    if (
      conversationId !== null &&
      (await this.isAbout(conversationId, ref)) &&
      (await this.tasks.isOn(conversationId))
    ) {
      this.holds.holdForPerson(conversationId, tool);
    }
  }

  public async covers(
    { conversationId = null, ...ref }: BesideConversationInput,
    tool: HeldTool,
  ): Promise<boolean> {
    return (
      conversationId !== null &&
      this.holds.coversPerson(conversationId, tool) &&
      (await this.isAbout(conversationId, ref))
    );
  }

  private async isAbout(
    conversationId: string,
    { repoId, name }: ToolRef,
  ): Promise<boolean> {
    const tool = await this.toolOf(conversationId);
    return tool?.repoId === repoId && tool.name === name;
  }
}
