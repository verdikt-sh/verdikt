import type { DocumentKind, DocumentList } from "@repo/sdk";
import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import { documentListQuery } from "~/lib/host-queries";

const NO_TASK = "";

type Follow = { queryClient: QueryClient; taskId: string; signal: AbortSignal };

async function follow({ queryClient, taskId, signal }: Follow): Promise<void> {
  const { queryKey } = documentListQuery(taskId);
  const changes = await orpc.document.watchList.call(
    { taskId, after: 0 },
    { signal },
  );
  for await (const change of changes) {
    queryClient.setQueryData(queryKey, {
      documents: change.documents,
      variantDocuments: change.variantDocuments,
    });
    for (const changed of [
      orpc.variant.step.key({ input: { taskId } }),
      orpc.comment.countOpen.key({ input: { taskId } }),
      orpc.comment.listThreads.key({ input: { taskId } }),
      orpc.comment.listUnread.key(),
    ]) {
      void queryClient.invalidateQueries({ queryKey: changed });
    }
  }
}

function documentsOf(list: DocumentList) {
  return list.documents;
}

export function useDocumentList(taskId: string, ready: boolean) {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  const query = useQuery({
    ...documentListQuery(taskId),
    enabled: ready,
    select: documentsOf,
  });
  const following = ready && connection === "connected";
  useEffect(() => {
    if (!following) {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "documents of the task",
      signal: stop.signal,
      follow: (signal) => follow({ queryClient, taskId, signal }),
      rereads: documentListQuery(taskId).queryKey,
    });
    return () => {
      stop.abort();
    };
  }, [following, taskId, queryClient]);
  return query;
}

function filesOf({ documents, variantDocuments }: DocumentList) {
  return [...documents, ...variantDocuments];
}

export function useCachedDocumentFiles(taskId: string | null) {
  const { data } = useQuery({
    ...documentListQuery(taskId ?? NO_TASK),
    enabled: false,
    select: filesOf,
  });
  return taskId === null ? null : (data ?? null);
}

export function useCachedDocumentListed(
  taskId: string | null,
  path: string,
): boolean {
  const { data } = useQuery({
    ...documentListQuery(taskId ?? NO_TASK),
    enabled: false,
    select: (list: DocumentList) =>
      list.documents.some((document) => document.path === path),
  });
  return taskId !== null && data === true;
}

export function useCachedDocumentKind(
  taskId: string | null,
  path: string,
): DocumentKind | null {
  const { data } = useQuery({
    ...documentListQuery(taskId ?? NO_TASK),
    enabled: false,
    select: (list: DocumentList) =>
      filesOf(list).find((document) => document.path === path)?.kind ?? null,
  });
  return taskId === null ? null : (data ?? null);
}

export function useDocumentListReadAt(taskId: string, read: unknown): Date {
  const queryClient = useQueryClient();
  const readAtOf = (): number =>
    queryClient.getQueryState(documentListQuery(taskId).queryKey)
      ?.dataUpdatedAt ?? 0;
  const [last, setLast] = useState(() => ({ read, at: readAtOf() }));
  if (last.read !== read) {
    const at = readAtOf();
    setLast({ read, at });
    return new Date(at);
  }
  return new Date(last.at);
}
