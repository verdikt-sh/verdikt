import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import type { OccurrenceTrigger } from "@repo/core/modules/automation/domain/occurrence/occurrence.types";
import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  ToolService,
  type TriggerAnswer,
} from "@repo/core/modules/tool/tool.service";
import {
  type AutomationBed,
  bootAutomations,
  createAutomation,
  endFetch,
  REPORT,
  runAutomation,
  runOnceLaunched,
  TOOL_START,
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

  function cleared(id: string): number {
    return bed.notifier.cleared.filter(
      (scope) =>
        scope.kind === "notification" &&
        scope.id === `automation-trigger:${id}`,
    ).length;
  }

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

  describe("a trigger", () => {
    const MINUTE = 60_000;
    const REFUSED: TriggerAnswer = { kind: "key-refused", failure: "401" };
    const NOTHING: TriggerAnswer = { kind: "read", me: "u1", events: [] };
    const BROKEN: TriggerAnswer = { kind: "broken", failure: "No JSON" };
    const reads = vi.fn<() => Promise<TriggerAnswer>>();

    beforeEach(() => {
      reads.mockReset().mockResolvedValue(NOTHING);
      const tools = bed.module.get(ToolService, { strict: false });
      vi.spyOn(tools, "readTrigger").mockImplementation(reads);
      vi.spyOn(tools, "triggerTool").mockResolvedValue({
        level: "personal",
        repoId: null,
        name: "ready-tickets",
        description: null,
        inputs: [],
        fields: [],
        saysWhoActed: true,
        secrets: [{ name: "TICKET_KEY", found: "device", ready: true }],
        fingerprint: "v1",
        trust: "trusted",
        problem: null,
      });
    });

    async function follows(): Promise<string> {
      await bed.automations.recovered();
      const { id } = await createAutomation(bed, {
        name: "Fix tickets",
        starts: { ...TOOL_START, whose: { kind: "everyone" } },
        inputs: {},
      });
      await looks(id, 0);
      return id;
    }

    async function looks(id: string, minutes = 1): Promise<void> {
      bed.clock.advance(minutes * MINUTE);
      await bed.automations.lookNow(id);
    }

    it("that stops is told once, with what to do, and opens its automation", async () => {
      const id = await follows();
      reads.mockResolvedValue(REFUSED);
      await looks(id);
      await looks(id);
      await bed.automations.woke();
      await bed.automations.recovered();

      expect(bed.notifier.notified).toEqual([
        {
          id: `automation-trigger:${id}`,
          kind: "needs-you",
          title: "Fix tickets",
          subtitle: "Key refused",
          body: "TICKET_KEY was refused. Change it, then resume the automation.",
          target: { kind: "automation", automationId: id },
          sound: true,
        },
      ]);
    });

    it.each<{ answer: TriggerAnswer; says: string }>([
      {
        answer: { kind: "not-run", reason: "changed", failure: "x" },
        says: "ready-tickets changed since you trusted it. Read the change and trust it to go on.",
      },
      {
        answer: { kind: "not-run", reason: "untrusted", failure: "x" },
        says: "ready-tickets is not trusted yet. Read it and trust it to start.",
      },
      {
        answer: { kind: "not-run", reason: "missing", failure: "x" },
        says: "ready-tickets is no longer one of your tools that start automations. Put it back or choose another one.",
      },
      {
        answer: {
          kind: "not-run",
          reason: "secret-missing",
          failure: "TICKET_KEY is missing.",
        },
        says: "TICKET_KEY is missing. Once it is set, resume the automation.",
      },
      {
        answer: {
          kind: "read",
          me: "u1",
          events: Array.from({ length: 21 }, (_, index) => ({
            id: `new-${String(index)}`,
            title: "New",
            at: null,
            by: null,
            fields: {},
          })),
        },
        says: "ready-tickets found 21 new events at once, and none was started. Choose which ones to start.",
      },
    ])("says: $says", async ({ answer, says }) => {
      const id = await follows();
      reads.mockResolvedValueOnce(answer);
      await looks(id);

      expect(told()).toEqual([says]);
    });

    it("takes its notification back once resumed, and does not tell the same refusal again", async () => {
      const id = await follows();
      reads.mockResolvedValue(REFUSED);
      await looks(id);
      const before = cleared(id);
      await bed.automations.resume(id);
      expect(cleared(id)).toBe(before + 1);

      await looks(id);
      expect(told()).toHaveLength(1);

      reads.mockResolvedValueOnce(NOTHING);
      await bed.automations.resume(id);
      await looks(id);
      await looks(id);
      expect(told()).toHaveLength(2);
    });

    it("whose tool is broken for an hour is told once, and taken back when it works", async () => {
      const id = await follows();
      reads.mockResolvedValue(BROKEN);
      await looks(id);
      await looks(id, 30);
      expect(told()).toEqual([]);

      await looks(id, 30);
      await looks(id, 60);
      expect(told()).toEqual([
        "ready-tickets has failed for an hour, so nothing starts. Fix it: No JSON.",
      ]);

      const before = cleared(id);
      reads.mockResolvedValue(NOTHING);
      await looks(id);
      expect(cleared(id)).toBe(before + 1);
    });

    it("whose service is down, or that has no network, says nothing", async () => {
      const id = await follows();
      reads.mockResolvedValue({ kind: "down", failure: "503" });
      await looks(id);
      await looks(id, 90);
      bed.network.goOffline();
      await looks(id, 90);

      expect(told()).toEqual([]);
    });

    it("keeps its notification while the automation is renamed, and takes it back once turned off", async () => {
      const id = await follows();
      reads.mockResolvedValue(REFUSED);
      await looks(id);
      const before = cleared(id);
      const { repo } = (await bed.automations.get(id)) ?? {};
      await bed.automations.update({
        id,
        name: "Fix the tickets",
        flow: { level: "project", name: "report" },
        repoId: repo?.id ?? "",
        launchText: null,
        inputs: {},
        agent: null,
        starts: { ...TOOL_START, whose: { kind: "everyone" } },
      });
      expect(cleared(id)).toBe(before);

      await bed.automations.turn({ id, enabled: false });
      expect(cleared(id)).toBe(before + 1);
    });
  });

  describe("the end of a flow run", () => {
    it.each(["schedule", "catch-up", "event"] as const)(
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

    it.each(["schedule", "event"] as const)(
      "is told when a run on a %s fails",
      async (trigger) => {
        await ended(bed, { trigger, status: "failed" });
        expect(told()).toEqual(["The run ended failed."]);
      },
    );

    it("is told when a run the user started by hand succeeds", async () => {
      await ended(bed, { trigger: "manual", status: "success" });
      expect(told()).toEqual(["The run finished."]);
    });
  });
});
