import type { UnsentItem } from "@repo/sdk";

export type NotSentGroup = {
  key: string;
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

export function notSentGroups(items: readonly UnsentItem[]): NotSentGroup[] {
  const newestFirst = items.toSorted(
    (one, other) => Date.parse(other.since) - Date.parse(one.since),
  );
  return [...Map.groupBy(newestFirst, ({ taskId }) => taskId)]
    .toSorted(([one], [other]) => Number(one === null) - Number(other === null))
    .map(([taskId, held]) => ({
      key: taskId ?? OUTSIDE,
      title: titleOf(taskId, held),
      items: held,
    }));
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
