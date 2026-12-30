import type { ServerConnection, Task } from "@repo/sdk";
import {
  type QueryClient,
  queryOptions,
  skipToken,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { connectionOf } from "~/hooks/use-current-connection";
import {
  type DocLink,
  type DocLinkOutcome,
  type DocLinkTarget,
  refusalOf,
} from "~/lib/doc-link";
import { orpc } from "~/lib/host";
import {
  loadShownSpace,
  memberTaskQuery,
  preferencesQuery,
  serverQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { sharingPauseOf } from "~/lib/sharing-pause";

type Searched = Extract<DocLinkOutcome, { kind: "found" | "not-found" }>;

const NOT_FOUND: Searched = { kind: "not-found" };

async function resolveMine(
  queryClient: QueryClient,
  { task, path }: { task: Task; path: string },
): Promise<Searched> {
  const checked = await queryClient.query(
    orpc.document.checkPaths.queryOptions({
      input: { taskId: task.id, paths: [path] },
    }),
  );
  const kind = checked.paths.find((found) => found.path === path)?.kind;
  return kind === "markdown" || kind === "html"
    ? { kind: "found", owner: null, taskTitle: task.title }
    : NOT_FOUND;
}

async function resolveMember(
  queryClient: QueryClient,
  link: DocLink,
): Promise<Searched> {
  const view = await queryClient.query(
    memberTaskQuery(link.taskId, await loadShownSpace(queryClient)),
  );
  if (
    view === null ||
    !view.documents.some((document) => document.path === link.path)
  ) {
    return NOT_FOUND;
  }
  return {
    kind: "found",
    owner: { name: view.member.name },
    taskTitle: view.task.title,
  };
}

async function findMine(
  queryClient: QueryClient,
  taskId: string,
): Promise<Task | undefined> {
  const { queryKey } = taskListQuery();
  const cached = queryClient.getQueryData(queryKey) !== undefined;
  const { tasks } = await queryClient.query({
    ...taskListQuery(),
    staleTime: Infinity,
  });
  const mine = tasks.find((task) => task.id === taskId);
  if (mine !== undefined || !cached) {
    return mine;
  }
  const fresh = await queryClient.query({
    ...taskListQuery(),
    staleTime: 0,
  });
  return fresh.tasks.find((task) => task.id === taskId);
}

function refusalIn(
  link: DocLink,
  connection: ServerConnection | null,
): DocLinkOutcome | null {
  return refusalOf(link, {
    connection,
    paused: sharingPauseOf(connection) !== null,
  });
}

async function search(
  queryClient: QueryClient,
  link: DocLink,
): Promise<Searched> {
  const mine = await findMine(queryClient, link.taskId);
  return mine === undefined
    ? resolveMember(queryClient, link)
    : resolveMine(queryClient, { task: mine, path: link.path });
}

async function resolve(
  queryClient: QueryClient,
  link: DocLink,
): Promise<DocLinkOutcome> {
  const [server, preferences] = await Promise.all([
    queryClient.query(serverQuery()),
    queryClient.query(preferencesQuery()),
  ]);
  const connection = connectionOf(server, preferences.currentOrganisation);
  return refusalIn(link, connection) ?? search(queryClient, link);
}

export function useResolveDocLink(): (
  link: DocLink,
) => Promise<DocLinkOutcome> {
  const queryClient = useQueryClient();
  return (link) => resolve(queryClient, link);
}

function searchQuery(
  link: DocLink | null,
  connection: ServerConnection | null,
) {
  return queryOptions({
    queryKey: ["doc-link", link, connection],
    queryFn: link === null ? skipToken : ({ client }) => search(client, link),
    gcTime: 0,
  });
}

export function useDocLinkTarget(link: DocLink | null): DocLinkTarget | null {
  const server = useQuery({
    ...serverQuery(),
    staleTime: Infinity,
    enabled: link !== null,
  });
  const preferences = useQuery({
    ...preferencesQuery(),
    enabled: link !== null,
  });
  const loaded = server.data !== undefined && preferences.data !== undefined;
  const connection = connectionOf(
    server.data,
    preferences.data?.currentOrganisation,
  );
  const refusal = link === null || !loaded ? null : refusalIn(link, connection);
  const searched = useQuery({
    ...searchQuery(link, connection),
    enabled: loaded && refusal === null,
  });
  if (link === null) {
    return null;
  }
  if (refusal !== null) {
    return refusal.kind === "other-organisation" ? null : refusal;
  }
  if (server.isError || preferences.isError || searched.isError) {
    return "unreadable";
  }
  return searched.data ?? "pending";
}
