import type { ArchivedList } from "@repo/sdk";

export interface PutAway {
  readonly id: string;
  readonly title: string;
  readonly kind: "task" | "flow conversation";
  readonly place: string;
  readonly archivedAt: string;
}

export function putAway({
  tasks,
  flowConversations,
}: Pick<ArchivedList, "tasks" | "flowConversations">): PutAway[] {
  return [
    ...tasks.map(({ id, title, repoName, archivedAt }) => ({
      id,
      title,
      kind: "task" as const,
      place: repoName,
      archivedAt,
    })),
    ...flowConversations.map(
      ({ id, flowName, request, place, archivedAt }) => ({
        id,
        title: `${flowName}: ${request}`,
        kind: "flow conversation" as const,
        place,
        archivedAt,
      }),
    ),
  ];
}
