import type { ServerConnection, UnsentItem } from "@repo/sdk";

import type { OrganisationUnsent } from "~/api/unsent.queries";

export type NotSentGroup = {
  key: string;
  connection: ServerConnection;
  title: string;
  items: readonly UnsentItem[];
};

const OUTSIDE = "Outside a task";

const UNNAMED = "A task";

function titleOf(taskId: string | null, items: readonly UnsentItem[]): string {
  if (taskId === null) {
    return OUTSIDE;
  }
  const names = items.map(({ kind, title, taskTitle }) =>
    kind === "task" && title !== "" ? title : taskTitle,
  );
  return names.find((name) => name !== null) ?? UNNAMED;
}

function groupsOf({ connection, items }: OrganisationUnsent): NotSentGroup[] {
  const newestFirst = items.toSorted(
    (one, other) => Date.parse(other.since) - Date.parse(one.since),
  );
  return [...Map.groupBy(newestFirst, ({ taskId }) => taskId)]
    .toSorted(([one], [other]) => Number(one === null) - Number(other === null))
    .map(([taskId, held]) => ({
      key: `${connection.orgId}:${taskId ?? ""}`,
      connection,
      title: titleOf(taskId, held),
      items: held,
    }));
}

export function notSentGroups(
  organisations: readonly OrganisationUnsent[],
): NotSentGroup[] {
  return organisations.flatMap(groupsOf);
}

export function firstNotSent(
  groups: readonly NotSentGroup[],
  most: number,
): NotSentGroup[] {
  let left = most;
  return groups.flatMap((group) => {
    const items = group.items.slice(0, left);
    left -= items.length;
    return items.length === 0 ? [] : [{ ...group, items }];
  });
}
