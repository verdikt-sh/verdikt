import type { Automation, AutomationList } from "@repo/sdk";
import type { QueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

const NAMES = new Intl.Collator("en", { numeric: true });

export function sidebarAutomationsOf(
  automations: readonly Automation[],
): Automation[] {
  return automations
    .filter(({ enabled, runs }) => enabled || runs.length > 0)
    .toSorted(
      (a, b) => NAMES.compare(a.name, b.name) || (a.id < b.id ? -1 : 1),
    );
}

export function runTaskIdsOf(automations: readonly Automation[]): string[] {
  return sidebarAutomationsOf(automations).flatMap(({ runs }) =>
    runs.flatMap(({ task }) => (task === null ? [] : [task.id])),
  );
}

export function knownRunTaskIds(queryClient: QueryClient): string[] {
  return queryClient
    .getQueriesData<AutomationList>({ queryKey: orpc.automation.list.key() })
    .flatMap(([, list]) => runTaskIdsOf(list?.automations ?? []));
}
