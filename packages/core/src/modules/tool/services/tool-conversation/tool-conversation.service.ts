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
    input: BesideConversationInput,
    tool: HeldTool,
  ): Promise<void> {
    const taskId = await this.taskOf(input);
    if (taskId !== null && (await this.tasks.isOn(taskId))) {
      this.holds.holdForPerson(taskId, tool);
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

  public async taskOf({
    conversationId = null,
    ...ref
  }: BesideConversationInput): Promise<string | null> {
    return conversationId !== null && (await this.isAbout(conversationId, ref))
      ? conversationId
      : null;
  }

  private async isAbout(
    conversationId: string,
    { repoId, name }: ToolRef,
  ): Promise<boolean> {
    const tool = await this.toolOf(conversationId);
    return tool?.repoId === repoId && tool.name === name;
  }
}
