import { RUNS_A_PAGE } from "@repo/host/command/automation-names";
import type { ReadingHost } from "@repo/host/command/command-plan";
import type { NamedObject } from "@repo/host/command/object-names";
import type { ArchivedRun, ArchivedRunsInput } from "@repo/sdk";

export async function archivedRunsOf(
  { automation }: Pick<ReadingHost, "automation">,
  asked: Pick<ArchivedRunsInput, "automationId" | "search">,
): Promise<ArchivedRun[]> {
  const runs: ArchivedRun[] = [];
  let found: ArchivedRun[];
  do {
    const page = await automation.archivedRuns({
      ...asked,
      skip: runs.length,
      limit: RUNS_A_PAGE,
    });
    found = page.runs;
    runs.push(...found);
  } while (found.length === RUNS_A_PAGE);
  return runs;
}

export async function archivedRunTasks(
  host: Pick<ReadingHost, "automation">,
): Promise<NamedObject[]> {
  const { automations } = await host.automation.archived({ search: "" });
  const runs = await Promise.all(
    automations.map(({ automationId }) =>
      archivedRunsOf(host, { automationId, search: "" }),
    ),
  );
  return runs
    .flat()
    .flatMap(({ occurrence: { task, automationName } }) =>
      task === null ? [] : [{ id: task.id, title: automationName }],
    );
}
