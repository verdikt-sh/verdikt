import { ListArchivedQuery } from "@repo/core/modules/task/queries/list-archived/list-archived.query";
import type {
  ArchivedFlowConversation as CoreArchivedFlowConversation,
  ArchivedSession as CoreArchivedSession,
  ArchivedTask as CoreArchivedTask,
  ArchivedToolConversation as CoreArchivedToolConversation,
  ListArchivedResponseDto,
} from "@repo/core/modules/task/queries/list-archived/list-archived.response.dto";
import type {
  ArchivedInEverySpace,
  ArchivedList,
  ArchivedListInput,
  ArchivedSession,
  ArchivedTask,
} from "@repo/sdk";
import type {
  ArchivedFlowConversation,
  ArchivedToolConversation,
} from "@repo/sdk/task";

export function toListArchivedQuery({
  orgId,
}: ArchivedListInput): ListArchivedQuery {
  return new ListArchivedQuery({ space: { kind: "one", orgId: orgId } });
}

export function toListArchivedInEverySpaceQuery(): ListArchivedQuery {
  return new ListArchivedQuery({ space: { kind: "every" } });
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

function toArchivedToolConversation(
  conversation: CoreArchivedToolConversation,
): ArchivedToolConversation {
  return {
    id: conversation.id,
    repoId: conversation.repoId,
    toolName: conversation.toolName,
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
    toolConversations: list.toolConversations.map((conversation) =>
      toArchivedToolConversation(conversation),
    ),
    sessions: list.sessions.map((session) => toArchivedSession(session)),
  };
}

export function toArchivedInEverySpace(
  list: ListArchivedResponseDto,
): ArchivedInEverySpace {
  return {
    tasks: list.tasks.map((task) => ({
      ...toArchivedTask(task),
      orgId: task.orgId,
    })),
    flowConversations: list.flowConversations.map((conversation) => ({
      ...toArchivedFlowConversation(conversation),
      orgId: conversation.orgId,
    })),
    toolConversations: list.toolConversations.map((conversation) => ({
      ...toArchivedToolConversation(conversation),
      orgId: conversation.orgId,
    })),
    sessions: list.sessions.map((session) => ({
      ...toArchivedSession(session),
      orgId: session.orgId,
    })),
  };
}
