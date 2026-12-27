import type { DocumentPathInput } from "@repo/sdk";

import { orpc } from "~/lib/host";

export function archivedTaskQuery(taskId: string) {
  return orpc.archive.task.queryOptions({ input: { taskId } });
}

export function archivedDocumentsQuery(taskId: string) {
  return orpc.archive.documents.queryOptions({ input: { taskId } });
}

export function archivedDocumentQuery(input: DocumentPathInput) {
  return orpc.archive.readDocument.queryOptions({ input });
}

export function archivedDocumentBytesQuery(input: DocumentPathInput) {
  return orpc.archive.readDocumentBytes.queryOptions({
    input,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

export function sessionConversationQuery(sessionId: string) {
  return orpc.archive.conversation.queryOptions({ input: { sessionId } });
}
