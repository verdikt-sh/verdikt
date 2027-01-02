import { RUNS_A_PAGE } from "@repo/host/command/automation-names";
import type { ReadingHost } from "@repo/host/command/command-plan";
import type { NamedObject } from "@repo/host/command/object-names";
import { audienceNames } from "@repo/host/command/task-audience";
import type {
  ArchivedAutomation,
  ArchivedRun,
  ArchivedRunsInput,
} from "@repo/sdk";

export interface ArchivedAutomationInSpace extends ArchivedAutomation {
  readonly orgId: string | null;
}

export async function everyArchivedAutomation(
  host: Pick<ReadingHost, "automation" | "server">,
  search: string,
): Promise<ArchivedAutomationInSpace[]> {
  const spaces = [null, ...(await audienceNames(host)).keys()];
  const lists = await Promise.all(
    spaces.map(async (orgId) =>
      (await host.automation.archived({ orgId, search })).automations.map(
        (automation) => ({ ...automation, orgId }),
      ),
    ),
  );
  return lists.flat();
}

export async function archivedRunsOf(
  { automation }: Pick<ReadingHost, "automation">,
  asked: Pick<ArchivedRunsInput, "automationId" | "orgId" | "search">,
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
  host: Pick<ReadingHost, "automation" | "server">,
): Promise<NamedObject[]> {
  const automations = await everyArchivedAutomation(host, "");
  const runs = await Promise.all(
    automations.map(({ automationId, orgId }) =>
      archivedRunsOf(host, { automationId, orgId, search: "" }),
    ),
  );
  return runs
    .flat()
    .flatMap(({ occurrence: { task, automationName } }) =>
      task === null ? [] : [{ id: task.id, title: automationName }],
    );
}
