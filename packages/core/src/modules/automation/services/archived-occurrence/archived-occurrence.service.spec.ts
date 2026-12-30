import { EVERY_SPACE, oneSpace } from "@repo/core/libs/space/space-read";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { ArchivedOccurrenceService } from "@repo/core/modules/automation/services/archived-occurrence/archived-occurrence.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  type AutomationBed,
  bootAutomations,
  createAutomation,
  runAutomation,
  trustScripts,
} from "@repo/core/test-utils/automation-testing";
import { archivedTasks } from "@repo/core/test-utils/flow-testing";
import { createTaskInRepo } from "@repo/core/test-utils/task-creation-testing";
import { automationStampOf } from "@repo/sdk/automation-title";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const MINUTE = 60_000;
const OWN_TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const NORTHWIND = {
  orgId: "0190a3c2-7b1e-7c00-8000-0000000000aa",
  owner: "0190a3c2-7b1e-7c00-8000-0000000000bb",
};

describe("ArchivedOccurrenceService", () => {
  let bed: AutomationBed;
  let archived: ArchivedOccurrenceService;

  beforeEach(async () => {
    bed = await bootAutomations();
    archived = bed.module.get(ArchivedOccurrenceService);
    await trustScripts(bed);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function archivedRuns(
    automationId: string,
    count: number,
  ): Promise<{ id: string; namedAt: Date; taskId: string }[]> {
    const runs = [];
    for (let run = 0; run < count; run += 1) {
      bed.clock.advance(MINUTE);
      const { id, namedAt, task } = await runAutomation(bed, automationId);
      const taskId = task?.id ?? "";
      await bed.module.get(ArchiveService).archive(taskId);
      runs.unshift({ id, namedAt, taskId });
    }
    return runs;
  }

  async function listed(search: string, space = oneSpace(null)) {
    return (await archived.automations({ search, space })).automations;
  }

  async function pageOf(
    automationId: string,
    {
      search = "",
      skip = 0,
      orgId = null,
    }: { search?: string; skip?: number; orgId?: string | null } = {},
  ): Promise<string[]> {
    const runs = await archived.runs({
      automationId,
      orgId,
      search,
      skip,
      limit: 2,
    });
    return runs.map(({ occurrence }) => occurrence.id);
  }

  it("gathers the archived runs of each automation, removed ones too", async () => {
    const kept = await createAutomation(bed);
    bed.clock.advance(MINUTE);
    const removed = await createAutomation(bed, { name: "Digest" });
    await createAutomation(bed, { name: "Never archived" });
    const [last] = await archivedRuns(kept.id, 2);
    await archivedRuns(removed.id, 1);
    await bed.automations.remove(removed.id);

    expect(await listed("")).toEqual([
      {
        automationId: kept.id,
        name: "Client report",
        flowName: "report",
        repoName: "platform",
        removed: false,
        runs: 2,
        runsFound: 2,
        lastRunAt: last?.namedAt,
        orgId: null,
      },
      expect.objectContaining({ name: "Digest", removed: true, runs: 1 }),
    ]);
  });

  it("reads the archived runs by pages, the last one first", async () => {
    const { id } = await createAutomation(bed);
    const [third, second, first] = await archivedRuns(id, 3);

    expect(await pageOf(id)).toEqual([third?.id, second?.id]);
    expect(await pageOf(id, { skip: 2 })).toEqual([first?.id]);
    expect(await pageOf(id, { skip: 4 })).toEqual([]);
  });

  it("finds the runs of a date", async () => {
    const { id } = await createAutomation(bed);
    const [, second] = await archivedRuns(id, 3);
    const search = automationStampOf(second?.namedAt ?? new Date(0));

    expect(await listed(` ${search.toUpperCase()} `)).toEqual([
      expect.objectContaining({ runs: 3, runsFound: 1 }),
    ]);
    expect(await pageOf(id, { search })).toEqual([second?.id]);
  });

  it("leaves out a run whose task is restored", async () => {
    const { id } = await createAutomation(bed);
    const [run] = await archivedRuns(id, 1);
    await bed.module.get(ArchiveService).restore(run?.taskId ?? "");

    expect(await listed("")).toEqual([]);
    expect(await pageOf(id)).toEqual([]);
  });

  it("leaves out the automations of another space, even on the same repository", async () => {
    await bed.module.get(PreferenceService).attachOrganisation(NORTHWIND);
    const { id } = await createAutomation(bed);
    await archivedRuns(id, 1);

    expect(await listed("", oneSpace(NORTHWIND.orgId))).toEqual([]);
    expect(await pageOf(id, { orgId: NORTHWIND.orgId })).toEqual([]);
    expect(await listed("")).toEqual([
      expect.objectContaining({ automationId: id, runs: 1 }),
    ]);
  });

  it("reads the archived automations of every space at once, each marked with its space", async () => {
    await bed.module.get(PreferenceService).attachOrganisation(NORTHWIND);
    const personal = await createAutomation(bed);
    const shared = await createAutomation(bed, {
      name: "Shared report",
      orgId: NORTHWIND.orgId,
    });
    await archivedRuns(personal.id, 1);
    await archivedRuns(shared.id, 1);

    const every = await listed("", EVERY_SPACE);
    expect(every).toHaveLength(2);
    expect(every).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ automationId: personal.id, orgId: null }),
        expect.objectContaining({
          automationId: shared.id,
          orgId: NORTHWIND.orgId,
        }),
      ]),
    );
  });

  it("keeps the archived runs out of the archived tasks", async () => {
    const { id } = await createAutomation(bed);
    await archivedRuns(id, 1);
    await createTaskInRepo(bed, {
      taskId: OWN_TASK,
      root: "/code/other",
      originUrl: "git@example.com:other.git",
    });
    await bed.module.get(ArchiveService).archive(OWN_TASK);

    const tasks = await archivedTasks(bed);

    expect(tasks.map((task) => task.id)).toEqual([OWN_TASK]);
  });
});
