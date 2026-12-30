import type { ReadingHost } from "@repo/host/command/command-plan";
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
  host: Pick<ReadingHost, "task">,
): Promise<ArchivedInSpaces> {
  const list = await host.task.archivedInEverySpace();
  return {
    tasks: latestFirst(list.tasks),
    flowConversations: latestFirst(list.flowConversations),
    toolConversations: latestFirst(list.toolConversations),
    sessions: latestFirst(list.sessions),
  };
}
