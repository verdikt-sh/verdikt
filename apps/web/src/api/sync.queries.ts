import type { SyncStatus, SyncStatusSnapshot } from "@repo/sdk";
import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useEffectEvent } from "react";

import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import {
  archivedQuery,
  syncAnnouncementQuery,
  syncModeQuery,
  syncStatusQuery,
  taskListQuery,
} from "~/lib/host-queries";

export type SyncUploaded = { tasks: number; documents: number };

type Upload = Extract<SyncStatus, { state: "uploading" }>;

type SeeStatus = (status: SyncStatus) => void;

type Follow = {
  queryClient: QueryClient;
  see: SeeStatus;
  signal: AbortSignal;
};

function watchUploads(onUploaded: (uploaded: SyncUploaded) => void): SeeStatus {
  let upload: Upload | null = null;
  return (status) => {
    if (status.state === "uploading") {
      upload = status;
      return;
    }
    if (status.state === "synced" && upload !== null) {
      const { tasks, documents } = upload;
      upload = null;
      onUploaded({ tasks: tasks.total, documents: documents.total });
      return;
    }
    if (status.state === "solo") {
      upload = null;
    }
  };
}

async function readPulledAgain(queryClient: QueryClient): Promise<void> {
  await Promise.all(
    [
      taskListQuery().queryKey,
      archivedQuery().queryKey,
      orpc.comment.listThreads.key(),
      orpc.comment.countOpen.key(),
      orpc.comment.listUnread.key(),
      orpc.comment.author.key(),
      orpc.server.get.key(),
      orpc.server.listMembers.key(),
    ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
}

async function follow({ queryClient, see, signal }: Follow): Promise<void> {
  const { queryKey } = syncStatusQuery();
  const shown = queryClient.getQueryData<SyncStatusSnapshot>(queryKey);
  let pulled = 0;
  if (shown !== undefined) {
    if (shown.pulled !== pulled) {
      await readPulledAgain(queryClient);
      pulled = shown.pulled;
    }
    see(shown.status);
  }
  const changes = await orpc.sync.watchStatus.call(
    { after: shown?.next ?? 0 },
    { signal },
  );
  for await (const change of changes) {
    if (change.pulled !== pulled) {
      await readPulledAgain(queryClient);
    }
    queryClient.setQueryData(queryKey, change);
    pulled = change.pulled;
    see(change.status);
  }
}

export function useSyncAnnouncement() {
  return useQuery(syncAnnouncementQuery());
}

export function useSyncMode() {
  return useQuery(syncModeQuery());
}

export function useSyncStatusFeed(
  onUploaded: (uploaded: SyncUploaded) => void,
): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  const uploaded = useEffectEvent(onUploaded);
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    const see = watchUploads(uploaded);
    void followAgainOnce(queryClient, {
      name: "sync status",
      signal: stop.signal,
      follow: (signal) => follow({ queryClient, see, signal }),
      rereads: syncStatusQuery().queryKey,
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient]);
}

export function useSyncStatus<Selected>(
  select: (status: SyncStatus) => Selected,
) {
  return useQuery({
    ...syncStatusQuery(),
    select: (snapshot) => select(snapshot.status),
  });
}
