import type { ReadingHost } from "@repo/host/command/command-plan";
import { audienceNames } from "@repo/host/command/task-audience";
import type { ArchivedList } from "@repo/sdk";

export type InSpace<Item> = Item & { readonly orgId: string | null };

export type ArchivedInSpaces = {
  readonly [Kind in keyof ArchivedList]: InSpace<ArchivedList[Kind][number]>[];
};

export interface PutAway {
  readonly id: string;
  readonly title: string;
  readonly kind: "task" | "flow conversation" | "tool conversation";
  readonly place: string;
  readonly archivedAt: string;
}

export function putAway({
  tasks,
  flowConversations,
  toolConversations,
}: Pick<
  ArchivedInSpaces,
  "tasks" | "flowConversations" | "toolConversations"
>): InSpace<PutAway>[] {
  return [
    ...tasks.map(({ id, orgId, title, repoName, archivedAt }) => ({
      id,
      orgId,
      title,
      kind: "task" as const,
      place: repoName,
      archivedAt,
    })),
    ...flowConversations.map(
      ({ id, orgId, flowName, request, place, archivedAt }) => ({
        id,
        orgId,
        title: `${flowName}: ${request}`,
        kind: "flow conversation" as const,
        place,
        archivedAt,
      }),
    ),
    ...toolConversations.map(
      ({ id, orgId, toolName, request, place, archivedAt }) => ({
        id,
        orgId,
        title: `${toolName}: ${request}`,
        kind: "tool conversation" as const,
        place,
        archivedAt,
      }),
    ),
  ];
}

function latestFirst<Item extends { readonly archivedAt: string }>(
  items: readonly Item[],
): Item[] {
  return items.toSorted((one, other) =>
    other.archivedAt.localeCompare(one.archivedAt),
  );
}

export async function everyArchived(
  host: Pick<ReadingHost, "task" | "server">,
): Promise<ArchivedInSpaces> {
  const spaces = [null, ...(await audienceNames(host)).keys()];
  const lists = await Promise.all(
    spaces.map(async (orgId) => {
      const list = await host.task.archived({ orgId });
      const inSpace = <Item>(items: readonly Item[]): InSpace<Item>[] =>
        items.map((item) => ({ ...item, orgId }));
      return {
        tasks: inSpace(list.tasks),
        flowConversations: inSpace(list.flowConversations),
        toolConversations: inSpace(list.toolConversations),
        sessions: inSpace(list.sessions),
      };
    }),
  );
  return {
    tasks: latestFirst(lists.flatMap(({ tasks }) => tasks)),
    flowConversations: latestFirst(
      lists.flatMap(({ flowConversations }) => flowConversations),
    ),
    toolConversations: latestFirst(
      lists.flatMap(({ toolConversations }) => toolConversations),
    ),
    sessions: latestFirst(lists.flatMap(({ sessions }) => sessions)),
  };
}
