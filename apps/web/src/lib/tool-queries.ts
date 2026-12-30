import type { ToolCallDetail } from "@repo/sdk";
import { queryOptions } from "@tanstack/react-query";

import { type FollowedLog, followedLog } from "~/lib/followed-log";
import { orpc } from "~/lib/host";
import type { ListedTool, ToolRef } from "~/lib/tool-ref";

const KEPT_CALLS = 100;

export type FollowedCall = FollowedLog & { call: ToolCallDetail | null };

const NOT_FOLLOWED: FollowedCall = {
  call: null,
  lines: [],
  dropped: 0,
  next: 0,
};

export function toolGroupsQuery() {
  return orpc.tool.groups.queryOptions({ staleTime: Infinity });
}

export function toolQuery(
  { repoId, name }: ToolRef,
  conversationId: string | null = null,
) {
  return orpc.tool.get.queryOptions({
    input:
      conversationId === null
        ? { repoId, name }
        : { repoId, name, conversationId },
    staleTime: Infinity,
  });
}

export function toolGuideQuery() {
  return orpc.tool.guide.queryOptions({ staleTime: Infinity });
}

export function toolFilesQuery(repoId: string) {
  return orpc.tool.files.queryOptions({ input: { repoId } });
}

export function toolCallsQuery(
  { repoId, tool }: ListedTool,
  orgId: string | null,
) {
  return orpc.tool.calls.queryOptions({
    input: {
      repoId,
      name: tool.name,
      level: tool.level,
      limit: KEPT_CALLS,
      orgId,
    },
    staleTime: Infinity,
  });
}

export function lastToolCallsQuery(orgId: string | null) {
  return orpc.tool.lastCalls.queryOptions({
    input: { orgId },
    staleTime: Infinity,
  });
}

function isOver(followed: FollowedCall | undefined): boolean {
  return (followed?.call?.endedAt ?? null) !== null;
}

export function toolCallQuery(callId: string, orgId: string | null) {
  return queryOptions<FollowedCall>({
    queryKey: [...orpc.tool.watchCall.key(), callId, orgId],
    queryFn: async ({ client, queryKey, signal }) => {
      let followed =
        client.getQueryData<FollowedCall>(queryKey) ?? NOT_FOLLOWED;
      const changes = await orpc.tool.watchCall.call(
        { callId, after: followed.next, orgId },
        { signal },
      );
      for await (const change of changes) {
        followed = {
          call: change.call ?? followed.call,
          ...followedLog(followed, change),
        };
        client.setQueryData(queryKey, followed);
      }
      if (!isOver(followed)) {
        throw new Error("The host left before the end of the run.");
      }
      return followed;
    },
    staleTime: ({ state }) => (isOver(state.data) ? Infinity : 0),
  });
}
