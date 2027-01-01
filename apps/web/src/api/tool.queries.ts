import type {
  LastToolCalls,
  ToolCall,
  ToolDetail,
  ToolGroups,
  ToolLevel,
  TriggerTool,
} from "@repo/sdk";
import {
  type QueryClient,
  skipToken,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import {
  rereadNotificationPlaces,
  rereadSentNotifications,
} from "~/lib/notification-queries";
import { rereadEvenIfPreloading } from "~/lib/reread";
import {
  type FollowedCall,
  lastToolCallsQuery,
  toolCallQuery,
  toolCallsQuery,
  toolFilesQuery,
  toolGroupsQuery,
  toolGuideQuery,
  toolQuery,
  triggerToolsQuery,
} from "~/lib/tool-queries";
import { type ListedTool, toolKeyOf, type ToolRef } from "~/lib/tool-ref";

type ToolFeed = {
  name: string;
  follow: (queryClient: QueryClient, signal: AbortSignal) => Promise<void>;
};

const NONE: ReadonlyMap<string, string> = new Map();

const CATALOG_FEED: ToolFeed = { name: "tool catalog", follow: followCatalog };

const CALLS_FEED: ToolFeed = { name: "runs of the tools", follow: followCalls };

function lastRunsOf({ calls }: LastToolCalls): ReadonlyMap<string, string> {
  return new Map(
    calls.map(({ repoId, call }) => [
      toolKeyOf({ repoId, name: call.name }),
      call.startedAt ?? call.createdAt,
    ]),
  );
}

export function useToolGroups(): {
  groups: ToolGroups | null;
  failed: boolean;
} {
  const query = useQuery(toolGroupsQuery());
  return { groups: query.data ?? null, failed: query.isError };
}

export function useToolDetail(
  ref: ToolRef | null,
  conversationId: string | null = null,
): ToolDetail | null {
  return (
    useQuery(
      ref === null
        ? {
            queryKey: orpc.tool.get.queryKey({ input: skipToken }),
            queryFn: skipToken,
          }
        : { ...toolQuery(ref, conversationId), staleTime: 0 },
    ).data ?? null
  );
}

export function useToolToTrust({
  level,
  repoId,
  name,
}: ToolRef & { level: ToolLevel }): {
  tool: ToolDetail | null;
  loading: boolean;
  failed: boolean;
  reread: () => void;
} {
  const query = useQuery({
    ...toolQuery({ repoId, name }),
    staleTime: 0,
  });
  const found = query.data ?? null;
  return {
    tool: found?.level === level ? found : null,
    loading: query.isPending,
    failed: query.isError && query.data === undefined,
    reread: () => {
      void query.refetch();
    },
  };
}

export function useTriggerTools(): {
  tools: readonly TriggerTool[] | null;
  failed: boolean;
  reread: () => void;
} {
  const query = useQuery(triggerToolsQuery());
  return {
    tools: query.data?.tools ?? null,
    failed: query.isError && query.data === undefined,
    reread: () => {
      void query.refetch();
    },
  };
}

async function followCatalog(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const changes = await orpc.tool.watchCatalog.call(undefined, { signal });
  for (;;) {
    const change = await changes.next();
    if (change.done === true) {
      return;
    }
    void rereadEvenIfPreloading(queryClient, orpc.tool.groups.key());
    void rereadEvenIfPreloading(queryClient, orpc.tool.get.key());
    void rereadEvenIfPreloading(queryClient, orpc.tool.triggers.key());
    rereadNotificationPlaces(queryClient);
  }
}

async function followCalls(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const changes = await orpc.tool.watchCalls.call(undefined, { signal });
  for (;;) {
    const change = await changes.next();
    if (change.done === true) {
      return;
    }
    void rereadEvenIfPreloading(queryClient, orpc.tool.calls.key());
    void rereadEvenIfPreloading(queryClient, orpc.tool.lastCalls.key());
    rereadNotificationPlaces(queryClient);
    rereadSentNotifications(queryClient);
  }
}

export function useToolGuide(): { text: string | null; failed: boolean } {
  const query = useQuery(toolGuideQuery());
  return { text: query.data?.text ?? null, failed: query.isError };
}

export function useToolFiles(repoId: string): {
  files: readonly string[] | null;
  failed: boolean;
} {
  const query = useQuery(toolFilesQuery(repoId));
  return { files: query.data?.files ?? null, failed: query.isError };
}

export function useToolCalls(listed: ListedTool): readonly ToolCall[] | null {
  return useQuery(toolCallsQuery(listed)).data?.calls ?? null;
}

export function useLastToolRuns(): ReadonlyMap<string, string> {
  return useQuery({ ...lastToolCallsQuery(), select: lastRunsOf }).data ?? NONE;
}

export function useToolCall(callId: string | null): {
  followed: FollowedCall | null;
  failed: boolean;
} {
  const query = useQuery(
    callId === null
      ? { queryKey: orpc.tool.watchCall.key(), queryFn: skipToken }
      : toolCallQuery(callId),
  );
  return { followed: query.data ?? null, failed: query.isError };
}

function useToolFeed({ name, follow }: ToolFeed): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name,
      signal: stop.signal,
      follow: (signal) => follow(queryClient, signal),
      rereads: orpc.tool.key(),
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient, name, follow]);
}

export function useToolFeeds(): void {
  useToolFeed(CATALOG_FEED);
  useToolFeed(CALLS_FEED);
}
