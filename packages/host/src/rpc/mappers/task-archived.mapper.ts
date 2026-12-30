import { ListArchivedQuery } from "@repo/core/modules/task/queries/list-archived/list-archived.query";
import type {
  ArchivedFlowConversation as CoreArchivedFlowConversation,
  ArchivedSession as CoreArchivedSession,
  ArchivedTask as CoreArchivedTask,
  ListArchivedResponseDto,
} from "@repo/core/modules/task/queries/list-archived/list-archived.response.dto";
import type {
  ArchivedList,
  ArchivedListInput,
  ArchivedSession,
  ArchivedTask,
} from "@repo/sdk";
import type { ArchivedFlowConversation } from "@repo/sdk/task";

export function toListArchivedQuery({
  orgId,
}: ArchivedListInput): ListArchivedQuery {
  return new ListArchivedQuery({ orgId });
}

function toArchivedTask(task: CoreArchivedTask): ArchivedTask {
  return {
    id: task.id,
    title: task.title,
    flowName: task.flowName,
    repoName: task.repoName,
    sessionCount: task.sessionCount,
    documentCount: task.documentCount,
    onCheckout: task.onCheckout,
    archivedAt: task.archivedAt.toISOString(),
  };
}

function toArchivedSession(session: CoreArchivedSession): ArchivedSession {
  return {
    id: session.id,
    title: session.title,
    taskId: session.taskId,
    taskTitle: session.taskTitle,
    repoName: session.repoName,
    archivedAt: session.archivedAt.toISOString(),
  };
}

function toArchivedFlowConversation(
  conversation: CoreArchivedFlowConversation,
): ArchivedFlowConversation {
  return {
    id: conversation.id,
    flowId: conversation.flowId,
    flowName: conversation.flowName,
    request: conversation.request,
    place: conversation.place,
    archivedAt: conversation.archivedAt.toISOString(),
  };
}

export function toArchived(list: ListArchivedResponseDto): ArchivedList {
  return {
    tasks: list.tasks.map((task) => toArchivedTask(task)),
    flowConversations: list.flowConversations.map((conversation) =>
      toArchivedFlowConversation(conversation),
    ),
    toolConversations: list.toolConversations.map((conversation) => ({
      id: conversation.id,
      repoId: conversation.repoId,
      toolName: conversation.toolName,
      request: conversation.request,
      place: conversation.place,
      archivedAt: conversation.archivedAt.toISOString(),
    })),
    sessions: list.sessions.map((session) => toArchivedSession(session)),
  };
}
