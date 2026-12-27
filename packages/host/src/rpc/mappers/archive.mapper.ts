import { DownloadConversationCommand } from "@repo/core/modules/archive/commands/download-conversation/download-conversation.command";
import { GetArchivedTaskQuery } from "@repo/core/modules/archive/queries/get-archived-task/get-archived-task.query";
import type { GetArchivedTaskResponseDto } from "@repo/core/modules/archive/queries/get-archived-task/get-archived-task.response.dto";
import { ListArchivedDocumentsQuery } from "@repo/core/modules/archive/queries/list-archived-documents/list-archived-documents.query";
import type { ListArchivedDocumentsResponseDto } from "@repo/core/modules/archive/queries/list-archived-documents/list-archived-documents.response.dto";
import { ListConversationsHereQuery } from "@repo/core/modules/archive/queries/list-conversations-here/list-conversations-here.query";
import type { ListConversationsHereResponseDto } from "@repo/core/modules/archive/queries/list-conversations-here/list-conversations-here.response.dto";
import { ListServerConversationsQuery } from "@repo/core/modules/archive/queries/list-server-conversations/list-server-conversations.query";
import type { ListServerConversationsResponseDto } from "@repo/core/modules/archive/queries/list-server-conversations/list-server-conversations.response.dto";
import { ReadArchivedConversationQuery } from "@repo/core/modules/archive/queries/read-archived-conversation/read-archived-conversation.query";
import type { ReadArchivedConversationResponseDto } from "@repo/core/modules/archive/queries/read-archived-conversation/read-archived-conversation.response.dto";
import { ReadArchivedDocumentBytesQuery } from "@repo/core/modules/archive/queries/read-archived-document-bytes/read-archived-document-bytes.query";
import { ReadArchivedDocumentQuery } from "@repo/core/modules/archive/queries/read-archived-document/read-archived-document.query";
import type { ReadArchivedDocumentResponseDto } from "@repo/core/modules/archive/queries/read-archived-document/read-archived-document.response.dto";
import type { ConversationDownload as DownloadConversationResponse } from "@repo/core/modules/conversation-download/conversation-download.service";
import type { UndatedFileContent } from "@repo/core/modules/document/document.service";
import type { DocumentPathInput } from "@repo/sdk";
import type {
  ArchivedConversation,
  ArchivedDocumentRead,
  ArchivedDocuments,
  ArchivedFile,
  ArchivedTaskRead,
  ArchivedTaskToolConversation,
  ConversationDownload,
  ConversationRead,
  ConversationsHere,
  DownloadConversationInput,
  ReadArchivedTaskInput,
  ReadConversationInput,
  ServerConversations,
} from "@repo/sdk/archive";

export { toDocumentBytes as toArchivedDocumentBytes } from "@repo/host/rpc/mappers/document.mapper";

export function toGetArchivedTaskQuery(
  input: ReadArchivedTaskInput,
): GetArchivedTaskQuery {
  return new GetArchivedTaskQuery({ taskId: input.taskId });
}

function toArchivedFlowConversation(
  conversation: NonNullable<GetArchivedTaskResponseDto["flowConversation"]>,
): ArchivedConversation {
  return {
    sessionId: conversation.sessionId,
    flowId: conversation.flowId,
    flowName: conversation.flowName,
    request: conversation.request,
  };
}

function toArchivedToolConversation(
  conversation: NonNullable<GetArchivedTaskResponseDto["toolConversation"]>,
): ArchivedTaskToolConversation {
  return {
    sessionId: conversation.sessionId,
    repoId: conversation.repoId,
    toolName: conversation.toolName,
    request: conversation.request,
  };
}

export function toArchivedTaskView(
  task: GetArchivedTaskResponseDto | null,
): ArchivedTaskRead {
  if (task === null) {
    return null;
  }
  return {
    id: task.id,
    title: task.title,
    repoName: task.repoName,
    branch: task.branch,
    orgId: task.orgId,
    files: task.files,
    archivedAt: task.archivedAt.toISOString(),
    sessions: task.sessions.map((session) => ({
      id: session.id,
      title: session.title,
      agent: session.agent,
      lastActiveAt: session.lastActiveAt.toISOString(),
      hasConversation: session.hasConversation,
    })),
    flowConversation:
      task.flowConversation === null
        ? null
        : toArchivedFlowConversation(task.flowConversation),
    toolConversation:
      task.toolConversation === null
        ? null
        : toArchivedToolConversation(task.toolConversation),
  };
}

export function toListArchivedDocumentsQuery(
  input: ReadArchivedTaskInput,
): ListArchivedDocumentsQuery {
  return new ListArchivedDocumentsQuery({ taskId: input.taskId });
}

export function toArchivedDocuments({
  place,
  documents,
}: ListArchivedDocumentsResponseDto): ArchivedDocuments {
  return {
    place,
    documents: documents.map((document) => ({
      path: document.path,
      kind: document.kind,
      title: document.title,
      excerpt: document.excerpt,
      initialPrompt: document.initialPrompt,
    })),
  };
}

export function toReadArchivedDocumentQuery(
  input: DocumentPathInput,
): ReadArchivedDocumentQuery {
  return new ReadArchivedDocumentQuery({
    taskId: input.taskId,
    path: input.path,
  });
}

function toArchivedFile(file: UndatedFileContent): ArchivedFile {
  return {
    kind: file.kind,
    size: file.size,
    content: file.content,
    fingerprint: file.fingerprint,
    tooLarge: file.tooLarge,
  };
}

export function toArchivedDocumentRead(
  read: ReadArchivedDocumentResponseDto,
): ArchivedDocumentRead {
  return {
    kind: read.kind,
    file: read.file === null ? null : toArchivedFile(read.file),
  };
}

export function toReadArchivedDocumentBytesQuery(
  input: DocumentPathInput,
): ReadArchivedDocumentBytesQuery {
  return new ReadArchivedDocumentBytesQuery({
    taskId: input.taskId,
    path: input.path,
  });
}

export function toReadArchivedConversationQuery(
  input: ReadConversationInput,
): ReadArchivedConversationQuery {
  return new ReadArchivedConversationQuery({ sessionId: input.sessionId });
}

export function toConversationRead(
  read: ReadArchivedConversationResponseDto | null,
): ConversationRead {
  if (read === null) {
    return null;
  }
  return {
    messages: read.messages.map(({ from, text }) => ({ from, text })),
    whole: read.whole,
  };
}

export function toListConversationsHereQuery(): ListConversationsHereQuery {
  return new ListConversationsHereQuery();
}

export function toConversationsHere({
  sessions,
  conversationTasks,
}: ListConversationsHereResponseDto): ConversationsHere {
  return { sessions, conversationTasks };
}

export function toListServerConversationsQuery(
  input: ReadArchivedTaskInput,
): ListServerConversationsQuery {
  return new ListServerConversationsQuery({ taskId: input.taskId });
}

export function toServerConversations({
  orgId,
  conversations,
}: ListServerConversationsResponseDto): ServerConversations {
  return {
    orgId,
    conversations: conversations.map(({ sessionId, state }) => ({
      sessionId,
      state,
    })),
  };
}

export function toConversationDownload(
  ended: DownloadConversationResponse,
): ConversationDownload {
  return { ended };
}

export function toDownloadConversationCommand(
  input: DownloadConversationInput,
): DownloadConversationCommand {
  return new DownloadConversationCommand({
    taskId: input.taskId,
    sessionId: input.sessionId,
  });
}
