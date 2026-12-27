import type { DocumentPathInput } from "@repo/sdk";
import type { DownloadConversationInput } from "@repo/sdk/archive";
import { type QueryClient, queryOptions } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { archivedQuery } from "~/lib/host-queries";

const CONVERSATIONS_HERE = "conversationsHere";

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

export function conversationsHereQuery() {
  return orpc.archive.conversationsHere.queryOptions({
    meta: { reads: CONVERSATIONS_HERE },
  });
}

export function serverConversationsQuery(taskId: string) {
  return orpc.archive.serverConversations.queryOptions({ input: { taskId } });
}

export function downloadConversationQuery(input: DownloadConversationInput) {
  return queryOptions({
    queryKey: orpc.archive.downloadConversation.queryKey({ input }),
    queryFn: async ({ client }) => {
      const { ended } = await orpc.archive.downloadConversation.call(input);
      if (ended === "downloaded") {
        await client.query({
          ...sessionConversationQuery(input.sessionId),
          staleTime: 0,
        });
        client.removeQueries({ queryKey: conversationsHereQuery().queryKey });
        void client.invalidateQueries({
          queryKey: archivedTaskQuery(input.taskId).queryKey,
        });
      }
      return ended;
    },
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

export async function invalidateArchived(
  queryClient: QueryClient,
): Promise<void> {
  queryClient.removeQueries({ queryKey: orpc.archive.key(), type: "inactive" });
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: archivedQuery().queryKey }),
    queryClient.invalidateQueries({
      predicate: ({ meta }) => meta?.reads === CONVERSATIONS_HERE,
    }),
  ]);
}
