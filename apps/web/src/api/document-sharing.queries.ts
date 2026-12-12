import type { DocumentSharing, TaskList } from "@repo/sdk";
import { queryOptions, useQuery } from "@tanstack/react-query";

import { useServer } from "~/api/server.queries";
import { connectionOf } from "~/hooks/use-current-connection";
import { orpc } from "~/lib/host";
import { documentListQuery, taskListQuery } from "~/lib/host-queries";
import { notSharedText } from "~/lib/not-shared-text";

const NOTHING_HELD_BACK: ReadonlyMap<string, string> = new Map();

function heldBackOf(
  sharing: DocumentSharing | undefined,
  organisation: string,
): ReadonlyMap<string, string> {
  return new Map(
    (sharing?.items ?? []).map((item) => [
      item.name,
      notSharedText(item, organisation),
    ]),
  );
}

function sharingQuery(taskId: string, readAfter: readonly number[]) {
  return queryOptions({
    queryKey: [
      ...orpc.document.sharing.key({ input: { taskId } }),
      ...readAfter,
    ],
    queryFn: ({ signal }) => orpc.document.sharing.call({ taskId }, { signal }),
    staleTime: Infinity,
  });
}

export function useNotShared(taskId: string): ReadonlyMap<string, string> {
  const { data: orgId } = useQuery({
    ...taskListQuery(),
    enabled: false,
    select: (list: TaskList) =>
      list.tasks.find((task) => task.id === taskId)?.orgId ?? null,
  });
  const server = useServer();
  const organisation =
    connectionOf(server.data, orgId)?.organisation.name ?? null;
  const { dataUpdatedAt: listedAt } = useQuery({
    ...documentListQuery(taskId),
    enabled: false,
  });
  const sharing = useQuery({
    ...sharingQuery(taskId, [listedAt, server.dataUpdatedAt]),
    enabled: organisation !== null,
  });
  return organisation === null
    ? NOTHING_HELD_BACK
    : heldBackOf(sharing.data, organisation);
}
