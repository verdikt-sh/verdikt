import { Injectable } from "@nestjs/common";
import type {
  ArchivedFiles,
  GetArchivedTaskResponseDto,
} from "@repo/core/modules/archive/queries/get-archived-task/get-archived-task.response.dto";
import { ArchivedConversationService } from "@repo/core/modules/archive/services/archived-conversation/archived-conversation.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@Injectable()
export class ArchivedTaskService {
  public constructor(
    private readonly tasks: TaskService,
    private readonly worktrees: WorktreeService,
    private readonly flows: FlowService,
    private readonly sync: SyncService,
    private readonly conversations: ArchivedConversationService,
  ) {}

  public async read(
    taskId: string,
  ): Promise<GetArchivedTaskResponseDto | null> {
    const task = await this.tasks.summaryOf(taskId);
    if (!task?.archivedAt) {
      return null;
    }
    const [files, sessions, conversation, inOrganisation] = await Promise.all([
      this.filesOf(taskId),
      this.conversations.recordsOf(taskId),
      this.flows.conversationOf(taskId),
      this.sync.isAttached(task.orgId),
    ]);
    return {
      id: task.taskId,
      title: task.title,
      repoName: task.repoName,
      branch: task.branch,
      orgId: inOrganisation ? task.orgId : null,
      files,
      archivedAt: task.archivedAt,
      sessions,
      flowConversation:
        conversation === null
          ? null
          : {
              sessionId: conversation.sessionId,
              flowId: conversation.flowId,
              flowName: conversation.flowName,
              request: conversation.request,
            },
    };
  }

  private async filesOf(taskId: string): Promise<ArchivedFiles> {
    const [views, presence] = await Promise.all([
      this.worktrees.forTasks([taskId]),
      this.worktrees.folderOf(taskId),
    ]);
    if (views.get(taskId)?.kind === "checkout") {
      return "checkout";
    }
    return presence === "present" ? "here" : "gone";
  }
}
