import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import type { OccurrenceTrigger } from "@repo/core/modules/automation/domain/occurrence/occurrence.types";
import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  type AutomationBed,
  bootAutomations,
  createAutomation,
  endFetch,
  REPORT,
  runAutomation,
  runOnceLaunched,
  trustScripts,
} from "@repo/core/test-utils/automation-testing";
import { tellFlowRunEnded } from "@repo/core/test-utils/notification-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0199aaaa-0000-7000-8000-000000000001";
const RUN = "0199aaaa-0000-7000-8000-000000000002";
const NOW = new Date("2026-12-26T07:00:00Z");
const ASKS_MORE = REPORT.replace(
  "steps:",
  "  month: { type: text, required: true, label: Month }\nsteps:",
);

async function ended(
  bed: AutomationBed,
  {
    trigger,
    status,
  }: { trigger: OccurrenceTrigger; status: "success" | "failed" },
): Promise<void> {
  const { id } = await createAutomation(bed);
  await bed.module
    .get<symbol, OccurrenceRepositoryPort>(OCCURRENCE_REPOSITORY)
    .save(
      OccurrenceAggregate.reserve({
        id: RUN,
        taskId: TASK,
        automation: { id, name: "Client report" },
        trigger,
        scheduledFor: trigger === "manual" ? null : NOW,
        lateReason: null,
        namedAt: NOW,
        at: NOW,
      }),
    );
  await tellFlowRunEnded(
    bed.module,
    new FlowRunEndedEvent({
      runId: RUN,
      taskId: TASK,
      seq: 2,
      flow: "report",
      status,
      at: NOW,
    }),
  );
}

describe("AutomationProblemService", () => {
  let bed: AutomationBed;

  beforeEach(async () => {
    bed = await bootAutomations();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  function told(): string[] {
    return bed.notifier.notified.map(({ body }) => body);
  }

  async function heldRun(id: string): Promise<string> {
    const run = await runAutomation(bed, id);
    expect(run.status).toBe("held");
    return run.id;
  }

  describe("a held run", () => {
    it("is told with its action, and opens its page", async () => {
      const { id } = await createAutomation(bed);

      const run = await heldRun(id);

      expect(bed.notifier.notified).toEqual([
        {
          id: `held-run:${id}`,
          kind: "needs-you",
          title: "Client report",
          subtitle: "Needs your approval",
          body: "fetch.sh is new. Approve it to start the run.",
          target: { kind: "held-run", automationId: id, occurrenceId: run },
          sound: true,
        },
      ]);
    });

    it("is told once while the same script waits, whoever set the last one aside", async () => {
      const { id } = await createAutomation(bed);
      await heldRun(id);
      const second = await heldRun(id);
      await bed.automations.skip(second);
      await heldRun(id);

      expect(told()).toHaveLength(1);
    });

    it("is told again for a new problem, and once a run started in between", async () => {
      const { id } = await createAutomation(bed);
      await heldRun(id);
      bed.putFlow("report", `requires: [pandoc]\n${REPORT}`);
      await trustScripts(bed);
      await heldRun(id);
      bed.putFlow("report", REPORT);
      const { task } = await runAutomation(bed, id);
      await endFetch(bed, { taskId: task?.id ?? "", status: "success" });
      await vi.waitFor(() => {
        expect(told()).toContain("Send the report?");
      });
      bed.putFlow("report", `requires: [pandoc]\n${REPORT}`);
      await heldRun(id);

      expect(told()).toEqual([
        "fetch.sh is new. Approve it to start the run.",
        "Install pandoc, then try again.",
        "Send the report?",
        "Install pandoc, then try again.",
      ]);
    });

    it("is told again when the script changed once more after the approval", async () => {
      const { id } = await createAutomation(bed);
      const run = await heldRun(id);
      const held = await bed.automations.getOccurrence(run);
      bed.putScript("#!/bin/sh\necho again\n");
      await bed.automations.approve({
        id: run,
        shown: held?.questions ?? [],
        shownTools: [],
        shownFlowTrusts: [],
      });

      await vi.waitFor(() => {
        expect(told()).toHaveLength(2);
      });
    });

    it("keeps its notification while a newer run waits for the same thing", async () => {
      const { id } = await createAutomation(bed);
      await heldRun(id);
      const second = await heldRun(id);

      expect(told()).toHaveLength(1);
      expect(bed.notifier.notified).toHaveLength(1);
      expect(bed.notifier.cleared).toEqual([
        { kind: "notification", id: `held-run:${id}` },
      ]);

      bed.notifier.cleared.length = 0;
      await bed.automations.skip(second);
      expect(bed.notifier.cleared).toEqual([
        { kind: "notification", id: `held-run:${id}` },
      ]);
    });

    it("is told once when Try again meets the same missing command", async () => {
      const { id } = await createAutomation(bed);
      bed.putFlow("report", `requires: [pandoc]\n${REPORT}`);
      await trustScripts(bed);
      const run = await heldRun(id);
      await bed.automations.approve({
        id: run,
        shown: [],
        shownTools: [],
        shownFlowTrusts: [],
      });
      expect(await runOnceLaunched(bed, run)).toMatchObject({ status: "held" });

      expect(told()).toEqual(["Install pandoc, then try again."]);
    });

    it("says nothing when the user wants no such notification", async () => {
      await bed.module
        .get(PreferenceService)
        .set("deviceNotifications", { "automation-held": false });
      const { id } = await createAutomation(bed);

      await heldRun(id);

      expect(told()).toEqual([]);
    });
  });

  describe("a pause", () => {
    it("is told once, and takes its notification back when it ends", async () => {
      const { id } = await createAutomation(bed);
      await trustScripts(bed);
      bed.putFlow("report", ASKS_MORE);
      await runAutomation(bed, id);
      await runAutomation(bed, id);

      expect(bed.notifier.notified).toEqual([
        expect.objectContaining({
          id: `automation:${id}`,
          kind: "needs-you",
          title: "Client report",
          subtitle: "Paused",
          body: "/report now asks for Month. Fill it in.",
          target: { kind: "automation", automationId: id },
        }),
      ]);

      bed.notifier.cleared.length = 0;
      bed.putFlow("report", REPORT);
      await runAutomation(bed, id);
      expect(bed.notifier.cleared).toContainEqual({
        kind: "notification",
        id: `automation:${id}`,
      });
    });

    it("that came while the automation was off is told once it is on", async () => {
      const { id } = await createAutomation(bed);
      await trustScripts(bed);
      await bed.automations.turn({ id, enabled: false });
      bed.putFlow("report", ASKS_MORE);
      await runAutomation(bed, id);
      expect(told()).toEqual([]);

      await bed.automations.turn({ id, enabled: true });
      expect(told()).toEqual(["/report now asks for Month. Fill it in."]);
    });

    it("takes everything back once the automation is removed", async () => {
      const { id } = await createAutomation(bed);
      await heldRun(id);
      await bed.automations.remove(id);

      expect(bed.notifier.cleared).toContainEqual({
        kind: "automation",
        automationId: id,
      });
    });

    it("never fails the run it is about", async () => {
      const { id } = await createAutomation(bed);
      vi.spyOn(bed.notifier, "notify").mockRejectedValue(new Error("no"));

      expect(await runAutomation(bed, id)).toMatchObject({ status: "held" });
    });
  });

  describe("the end of a flow run", () => {
    it.each(["schedule", "catch-up"] as const)(
      "is not told when a %s run succeeds",
      async (trigger) => {
        await ended(bed, { trigger, status: "success" });
        expect(told()).toEqual([]);
      },
    );

    it("is told when a later run of the task succeeds", async () => {
      vi.spyOn(bed.flows, "taskRuns").mockResolvedValue([
        {
          taskId: TASK,
          runId: RUN,
          flowName: "report",
          number: 2,
          keptFrom: null,
          numbered: true,
          level: "project",
          status: "success",
          stop: null,
          paused: false,
          currentSeq: null,
          stepIndex: 0,
          stepCount: 1,
          steps: [],
          outputs: [],
          agent: "claude",
        },
      ]);
      await ended(bed, { trigger: "schedule", status: "success" });
      expect(told()).toEqual(["The run finished."]);
    });

    it("is told when a scheduled run fails", async () => {
      await ended(bed, { trigger: "schedule", status: "failed" });
      expect(told()).toEqual(["The run ended failed."]);
    });

    it("is told when a run the user started by hand succeeds", async () => {
      await ended(bed, { trigger: "manual", status: "success" });
      expect(told()).toEqual(["The run finished."]);
    });
  });
});
