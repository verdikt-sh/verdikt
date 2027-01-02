import type { Automation, Task } from "@repo/sdk";

import { useRunsOfTasks } from "~/api/automation.queries";
import { useTaskList } from "~/api/task.queries";
import { runTaskIdsOf } from "~/lib/automation-runs";
import { sidebarSectionOf } from "~/lib/sidebar-sections";

export type TaskPlaces = {
  runs: ReadonlySet<string>;
  unplaced: ReadonlySet<string>;
};

export function useTaskPlaces(
  tasks: readonly Task[],
  known: { automations: readonly Automation[] | null; failed: boolean },
): TaskPlaces {
  const { automations, failed } = known;
  const loose = new Set(
    tasks
      .filter((task) => sidebarSectionOf(task) === "label:tasks")
      .map(({ id }) => id),
  );
  const runs = new Set(
    runTaskIdsOf(automations ?? []).filter((id) => loose.has(id)),
  );
  const ran = new Set(useTaskList().data?.automationRuns);
  const alike = tasks.filter(
    ({ id }) => loose.has(id) && !runs.has(id) && ran.has(id),
  );
  const listed = new Set(automations?.map(({ id }) => id));
  const answers = useRunsOfTasks(
    automations === null ? [] : alike.map(({ id }) => id),
  );
  const isUnplaced = (id: string): boolean => {
    if (automations === null) {
      return !failed;
    }
    const run = answers.get(id);
    return (
      run === undefined ||
      (run !== null && !run.automationRemoved && listed.has(run.automationId))
    );
  };
  return {
    runs,
    unplaced: new Set(alike.flatMap(({ id }) => (isUnplaced(id) ? [id] : []))),
  };
}
