import type {
  ServerConnection,
  RefusalNotice,
  SyncStatus,
  SyncStatusSnapshot,
} from "@repo/sdk";
import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useEffectEvent } from "react";

import { connectionOf } from "~/hooks/use-current-connection";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import {
  archivedQuery,
  invalidateServerState,
  serverQuery,
  syncStatusQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { loadQuery } from "~/lib/load-query";

export type SyncUploaded = { tasks: number; documents: number };

type Upload = Extract<SyncStatus, { state: "uploading" }>;

type SeeStatus = (status: SyncStatus) => void;

type Follow = {
  queryClient: QueryClient;
  see: SeeStatus;
  signal: AbortSignal;
};

type Refused = (notice: RefusalNotice, connection: ServerConnection) => void;

interface FollowRefusalNotices {
  queryClient: QueryClient;
  refused: Refused;
  signal: AbortSignal;
}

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

function watchLink(queryClient: QueryClient): SeeStatus {
  let offline = false;
  return ({ state }) => {
    const now = state === "offline";
    if (now !== offline) {
      offline = now;
      void invalidateServerState(queryClient);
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
    const seeUpload = watchUploads(uploaded);
    const seeLink = watchLink(queryClient);
    const see: SeeStatus = (status) => {
      seeUpload(status);
      seeLink(status);
    };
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

async function connectionOfNotice(
  queryClient: QueryClient,
  { orgId }: RefusalNotice,
): Promise<ServerConnection | null> {
  const known = connectionOf(
    queryClient.getQueryData(serverQuery().queryKey),
    orgId,
  );
  if (known !== null) {
    return known;
  }
  try {
    const server = await loadQuery(queryClient, {
      ...serverQuery(),
      staleTime: 0,
    });
    return connectionOf(server, orgId);
  } catch (error) {
    console.error(
      "Verdikt could not read the server of a refusal notice.",
      error,
    );
    return null;
  }
}

async function followRefusalNotices({
  queryClient,
  refused,
  signal,
}: FollowRefusalNotices): Promise<void> {
  const notices = await orpc.sync.watchRefusalNotices.call(undefined, {
    signal,
  });
  for await (const notice of notices) {
    const connection = await connectionOfNotice(queryClient, notice);
    if (connection !== null) {
      refused(notice, connection);
    }
  }
}

export function useRefusalNotices(onRefused: Refused): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  const refused = useEffectEvent(onRefused);
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "sync refusal notices",
      signal: stop.signal,
      follow: (signal) =>
        followRefusalNotices({ queryClient, refused, signal }),
      rereads: serverQuery().queryKey,
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient]);
}

export function useShownSnapshot<Selected>(
  select: (snapshot: SyncStatusSnapshot) => Selected,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const { current } = useShownSpace();
  return useQuery({
    ...syncStatusQuery(),
    enabled,
    select: (snapshot) =>
      snapshot.orgId === current ? select(snapshot) : null,
  });
}

export function useSyncStatus<Selected>(
  select: (status: SyncStatus) => Selected,
) {
  return useShownSnapshot(({ status }) => select(status));
}

export function useLiveUpdates(): boolean {
  const { data } = useShownSnapshot(({ live }) => live, { enabled: false });
  return data ?? true;
}
