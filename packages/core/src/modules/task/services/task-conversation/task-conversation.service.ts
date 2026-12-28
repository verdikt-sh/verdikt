import { Injectable } from "@nestjs/common";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  FLOW_FORMAT,
  FlowService,
  type FlowTarget,
} from "@repo/core/modules/flow/flow.service";
import type { ChangeFlowProps } from "@repo/core/modules/task/commands/change-flow/change-flow.command";
import type { FlowConversationTaskResponseDto } from "@repo/core/modules/task/commands/change-flow/change-flow.response.dto";
import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";
import type { NewFlowProps } from "@repo/core/modules/task/commands/new-flow/new-flow.command";
import type { WriteToolProps } from "@repo/core/modules/task/commands/write-tool/write-tool.command";
import {
  flowConversationPrompt,
  flowConversationTitle,
} from "@repo/core/modules/task/domain/task/flow-conversation.catalog";
import {
  toolConversationPrompt,
  toolConversationTitle,
} from "@repo/core/modules/task/domain/task/tool-conversation.catalog";
import { TaskCreationService } from "@repo/core/modules/task/services/task-creation/task-creation.service";
import { TOOL_GUIDE, ToolService } from "@repo/core/modules/tool/tool.service";

type FlowConversationAsk = Pick<ChangeFlowProps, "id" | "request" | "session">;

@Injectable()
export class TaskConversationService {
  public constructor(
    private readonly creation: TaskCreationService,
    private readonly flows: FlowService,
    private readonly tools: ToolService,
    private readonly agents: AgentProviderService,
  ) {}

  private async canWrite({
    session,
  }: Pick<ChangeFlowProps, "session">): Promise<void> {
    this.agents.requireCommand(
      session.agent ?? (await this.agents.defaultAgent()),
    );
  }

  public async changeFlow({
    flowId,
    ...props
  }: ChangeFlowProps): Promise<FlowConversationTaskResponseDto> {
    await this.canWrite(props);
    return this.flowConversation(
      await this.flows.changeTargetOf(flowId),
      props,
    );
  }

  public async newFlow({
    repoId,
    level,
    name,
    from,
    ...props
  }: NewFlowProps): Promise<FlowConversationTaskResponseDto> {
    await this.canWrite(props);
    return this.flowConversation(
      await this.flows.newTargetOf({ repoId, level, name, from }),
      props,
    );
  }

  private async flowConversation(
    target: FlowTarget,
    props: FlowConversationAsk,
  ): Promise<FlowConversationTaskResponseDto> {
    const { request } = props;
    const created = await this.creation.startConversation(props, {
      repoId: target.repoId,
      dir: target.dir,
      title: flowConversationTitle(target, request),
      promptOn: (branch) =>
        flowConversationPrompt({
          target,
          request,
          branch,
          format: FLOW_FORMAT,
        }),
      begin: (place) =>
        this.flows.conversationStarted({ target, request, ...place }),
    });
    return { ...created, flowId: target.id };
  }

  public async writeTool({
    repoId,
    name,
    purpose,
    ...props
  }: WriteToolProps): Promise<CreateTaskResponseDto> {
    await this.canWrite(props);
    const ref = { repoId, name };
    const target = await (purpose === "new"
      ? this.tools.newTargetOf(ref)
      : this.tools.changeTargetOf(ref));
    const { request } = props;
    return this.creation.startConversation(props, {
      repoId,
      dir: target.dir,
      title: toolConversationTitle(target, request),
      promptOn: (branch) =>
        toolConversationPrompt({
          target,
          request,
          branch,
          guide: TOOL_GUIDE,
        }),
      begin: (place) =>
        this.flows.toolConversationStarted({ tool: target, request, ...place }),
    });
  }
}
