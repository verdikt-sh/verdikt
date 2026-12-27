import { useQuery } from "@tanstack/react-query";

import {
  archivedDocumentBytesQuery,
  archivedDocumentQuery,
  archivedDocumentsQuery,
  archivedTaskQuery,
  sessionConversationQuery,
} from "~/lib/archived-queries";

export type ArchivedPath = { taskId: string; path: string };

export function useArchivedTask(taskId: string) {
  return useQuery(archivedTaskQuery(taskId));
}

export function useArchivedDocuments(taskId: string) {
  return useQuery(archivedDocumentsQuery(taskId));
}

export function useArchivedDocument(file: ArchivedPath) {
  return useQuery(archivedDocumentQuery(file));
}

export function useArchivedDocumentBytes(file: ArchivedPath) {
  return useQuery(archivedDocumentBytesQuery(file));
}

export function useSessionConversation(sessionId: string) {
  return useQuery(sessionConversationQuery(sessionId));
}
