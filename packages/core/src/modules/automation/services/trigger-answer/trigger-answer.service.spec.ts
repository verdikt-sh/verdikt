import {
  TRIGGER_EVENT_REPOSITORY,
  type TriggerEventRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-event/trigger-event.repository.port";
import type { ToolStart } from "@repo/core/modules/automation/domain/automation/automation.types";
import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";
import {
  ToolService,
  type TriggerAnswer,
  type TriggerTool,
} from "@repo/core/modules/tool/tool.service";
import {
  type AutomationBed,
  bootAutomations,
  createAutomation,
  TOOL_START,
  trustScripts,
} from "@repo/core/test-utils/automation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MINUTE = 60_000;
const START = new Date("2027-01-04T06:00:00.000Z");
const EVERYONE: ToolStart = {
  ...TOOL_START,
  whose: { kind: "everyone" },
  fills: { inputs: {}, launchText: null },
};
const TOOL: TriggerTool = {
  level: "personal",
  repoId: null,
  name: "ready-tickets",
  description: "Finds the tickets that are ready.",
  inputs: [],
  fields: [],
  saysWhoActed: true,
  secrets: [{ name: "TICKET_KEY", found: "device", ready: true }],
  fingerprint: "v2",
  trust: "changed",
  problem: null,
};

const SHOWN = {
  level: "personal",
  repoId: null,
  name: TOOL.name,
} as const;

type Read = Extract<TriggerAnswer, { kind: "read" }>;

function finds(count: number, prefix = "ticket"): Read {
  return {
    kind: "read",
    me: "u1",
    events: Array.from({ length: count }, (_, index) => ({
      id: `${prefix}-${String(index)}`,
      title: `Ticket ${String(index)}`,
      at: new Date(START.getTime() - (count - index) * 1000),
      by: { id: "u2", name: "Ana" },
      fields: {},
    })),
  };
}

const CHANGED: TriggerAnswer = {
  kind: "not-run",
  reason: "changed",
  failure: "It changed.",
};
const REFUSED: TriggerAnswer = { kind: "key-refused", failure: "401" };

describe("TriggerAnswerService", () => {
  let bed: AutomationBed;
  let events: TriggerEventRepositoryPort;
  let tool: TriggerTool | null;
  const reads = vi.fn<() => Promise<TriggerAnswer>>();
  const trusts = vi.fn<ToolService["trustTrigger"]>();

  beforeEach(async () => {
    tool = TOOL;
    reads.mockReset().mockResolvedValue(finds(0));
    trusts.mockReset().mockImplementation((_, fingerprint) => {
      const isShown = fingerprint === tool?.fingerprint;
      if (isShown && tool !== null) {
        tool = { ...tool, trust: "trusted" };
      }
      return Promise.resolve(isShown);
    });
    bed = await bootAutomations();
    bed.clock.set(START);
    events = bed.module.get<symbol, TriggerEventRepositoryPort>(
      TRIGGER_EVENT_REPOSITORY,
      { strict: false },
    );
    const tools = bed.module.get(ToolService, { strict: false });
    vi.spyOn(tools, "readTrigger").mockImplementation(reads);
    vi.spyOn(tools, "trustTrigger").mockImplementation(trusts);
    vi.spyOn(tools, "triggerTool").mockImplementation(() =>
      Promise.resolve(tool),
    );
    await trustScripts(bed);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  async function shown(id: string): Promise<AutomationDetailResponseDto> {
    const detail = await bed.automations.get(id);
    if (detail === null) {
      throw new Error("the automation is not there");
    }
    return detail;
  }

  async function follows(starts: ToolStart = EVERYONE): Promise<string> {
    await bed.automations.recovered();
    const { id } = await createAutomation(bed, { starts });
    await vi.waitFor(async () => {
      expect((await shown(id)).reading?.lookedAt).toEqual(bed.clock.now());
    });
    return id;
  }

  async function answered(id: string, answer: TriggerAnswer): Promise<void> {
    reads.mockResolvedValueOnce(answer);
    bed.clock.advance(MINUTE);
    await vi.waitFor(async () => {
      expect((await shown(id)).reading?.lookedAt).toEqual(bed.clock.now());
    });
  }

  async function burst(count = 25): Promise<{ id: string; burstAt: Date }> {
    const id = await follows();
    await answered(id, finds(count));
    const { reading } = await shown(id);
    if (reading?.stop?.reason !== "burst") {
      throw new Error("there was no burst");
    }
    return { id, burstAt: reading.stop.since };
  }

  async function countedEvents(): Promise<string[]> {
    return (await events.findAll())
      .filter(({ state }) => state === "counted")
      .map(({ key }) => key)
      .toSorted();
  }

  async function runsOf(automationId: string): Promise<string[]> {
    const { occurrences } = await bed.automations.listOccurrences({
      automationId,
      after: null,
      limit: 50,
    });
    const { queued } = await shown(automationId);
    return [...queued, ...occurrences].map(({ status }) => status);
  }

  describe("a burst", () => {
    it("shows what it asks about, newest first", async () => {
      const { id } = await burst();
      const { reading, askedEvents } = await shown(id);

      expect(reading).toMatchObject({
        stop: { reason: "burst", since: bed.clock.now(), problem: null },
        failure: null,
        nextLookAt: null,
        queued: 0,
        asked: 25,
      });
      expect(askedEvents).toHaveLength(25);
      expect(askedEvents[0]).toMatchObject({
        title: "Ticket 24",
        by: { id: "u2", name: "Ana" },
      });
      const [listed] = await bed.automations.list(null);
      expect(listed?.reading).toMatchObject({ asked: 25 });
    });

    it("starts only the events chosen, one at a time, and looks again", async () => {
      const { id, burstAt } = await burst();
      const { askedEvents } = await shown(id);
      const chosen = askedEvents.filter(({ title }) =>
        ["Ticket 3", "Ticket 7"].includes(title),
      );
      reads.mockClear();

      const answer = await bed.automations.answerBurst({
        id,
        burstAt,
        start: { kind: "chosen", eventIds: chosen.map((one) => one.id) },
      });

      expect(answer).toMatchObject({
        outcome: "answered",
        queued: 2,
        automation: { reading: { stop: null, asked: 0 }, askedEvents: [] },
      });
      await expect(countedEvents()).resolves.toEqual(["ticket-3", "ticket-7"]);
      await vi.waitFor(async () => {
        await expect(runsOf(id)).resolves.toEqual(
          expect.arrayContaining(["queued", "working"]),
        );
      });
      expect(reads).toHaveBeenCalledOnce();
    });

    it("starts them all", async () => {
      const { id, burstAt } = await burst();

      await expect(
        bed.automations.answerBurst({ id, burstAt, start: { kind: "all" } }),
      ).resolves.toMatchObject({ outcome: "answered", queued: 25 });
      await expect(countedEvents()).resolves.toHaveLength(25);
    });

    it("starts none, and never asks about them again", async () => {
      const { id, burstAt } = await burst();
      reads.mockResolvedValue(finds(25));

      await expect(
        bed.automations.answerBurst({ id, burstAt, start: { kind: "none" } }),
      ).resolves.toMatchObject({ outcome: "answered", queued: 0 });
      await bed.automations.lookNow(id);

      await expect(runsOf(id)).resolves.toEqual([]);
      expect((await shown(id)).reading).toMatchObject({ stop: null, asked: 0 });
    });

    it("is answered once however often it is clicked", async () => {
      const { id, burstAt } = await burst();
      const all = { id, burstAt, start: { kind: "all" } } as const;

      const answers = await Promise.all([
        bed.automations.answerBurst(all),
        bed.automations.answerBurst(all),
      ]);

      expect(answers.map(({ outcome }) => outcome).toSorted()).toEqual([
        "answered",
        "gone",
      ]);
      await expect(runsOf(id)).resolves.toHaveLength(25);
    });

    it("starts nothing for another burst, for an event that was not asked about, or once turned off", async () => {
      const { id, burstAt } = await burst();
      const start = { kind: "all" } as const;
      await expect(
        bed.automations.answerBurst({ id, burstAt: START, start }),
      ).resolves.toMatchObject({ outcome: "gone", queued: 0 });
      await expect(
        bed.automations.answerBurst({
          id,
          burstAt,
          start: { kind: "chosen", eventIds: [id] },
        }),
      ).resolves.toMatchObject({ outcome: "gone" });
      expect((await shown(id)).reading?.asked).toBe(25);

      await bed.automations.turn({ id, enabled: false });
      await expect(
        bed.automations.answerBurst({ id, burstAt, start }),
      ).resolves.toMatchObject({ outcome: "gone" });
      await expect(runsOf(id)).resolves.toEqual([]);
    });

    it("is not thrown away by resuming, which would lose what it found", async () => {
      const { id } = await burst();

      const after = await bed.automations.resume(id);

      expect(after?.reading).toMatchObject({
        stop: { reason: "burst" },
        asked: 25,
      });
    });
  });

  describe("trusting the tool", () => {
    it("trusts the version that was shown, and resumes every automation it stopped", async () => {
      const id = await follows();
      const { id: twin } = await createAutomation(bed, {
        name: "Twin",
        starts: EVERYONE,
      });
      await vi.waitFor(async () => {
        expect((await shown(twin)).reading?.lookedAt).toEqual(bed.clock.now());
      });
      reads.mockResolvedValue(CHANGED);
      bed.clock.advance(MINUTE);
      for (const one of [id, twin]) {
        await vi.waitFor(async () => {
          expect((await shown(one)).reading?.stop?.reason).toBe("tool-changed");
        });
      }
      reads.mockResolvedValue(finds(0));

      await expect(
        bed.automations.trustTool({ ...SHOWN, fingerprint: "v2" }),
      ).resolves.toEqual({
        outcome: "trusted",
        tool: { ...TOOL, trust: "trusted" },
      });

      for (const one of [id, twin]) {
        expect((await shown(one)).reading?.stop).toBeNull();
      }
    });

    it("trusts nothing when it changed since, and shows how it is now", async () => {
      const id = await follows();
      await answered(id, CHANGED);

      await expect(
        bed.automations.trustTool({ ...SHOWN, fingerprint: "v1" }),
      ).resolves.toEqual({ outcome: "changed", tool: TOOL });
      expect((await shown(id)).reading?.stop?.reason).toBe("tool-changed");
    });

    it("trusts nothing that no longer starts automations", async () => {
      tool = null;

      await expect(
        bed.automations.trustTool({ ...SHOWN, fingerprint: "v2" }),
      ).resolves.toEqual({ outcome: "missing", tool: null });
      expect(trusts).not.toHaveBeenCalled();
    });

    it("resumes what the tool of a repo starts, and not what the personal tool of its name does", async () => {
      const mine = await follows();
      await answered(mine, CHANGED);
      const ofRepo = await follows({
        ...EVERYONE,
        tool: { level: "project", name: TOOL.name },
      });
      await answered(ofRepo, CHANGED);
      const ref = { ...SHOWN, level: "project", repoId: bed.repoId } as const;

      await bed.automations.trustTool({
        ...ref,
        repoId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
        fingerprint: "v2",
      });
      expect((await shown(ofRepo)).reading?.stop).not.toBeNull();

      await expect(
        bed.automations.trustTool({ ...ref, fingerprint: "v2" }),
      ).resolves.toMatchObject({ outcome: "trusted" });

      expect(trusts).toHaveBeenLastCalledWith(ref, "v2");
      expect((await shown(ofRepo)).reading?.stop).toBeNull();
      expect((await shown(mine)).reading?.stop).toMatchObject({
        reason: "tool-changed",
      });
    });

    it("leaves a stop that trusting does not settle", async () => {
      const id = await follows();
      await answered(id, REFUSED);

      await bed.automations.trustTool({ ...SHOWN, fingerprint: "v2" });

      expect((await shown(id)).reading?.stop).toMatchObject({
        reason: "key-refused",
        problem: "401",
      });
    });
  });

  describe("what it says of the looks", () => {
    it("gives the reason of a failure, since when, and when it looks again", async () => {
      const id = await follows();
      await answered(id, {
        kind: "broken",
        failure: "It printed\n  no JSON.",
      });

      const at = bed.clock.now();
      expect((await shown(id)).reading).toEqual({
        lookedAt: at,
        nextLookAt: new Date(at.getTime() + MINUTE),
        failure: {
          reason: "broken",
          since: at,
          problem: "It printed no JSON.",
        },
        stop: null,
        queued: 0,
        asked: 0,
      });
    });

    it("shows the first 100 runs that wait, and counts them all", async () => {
      const { id, burstAt } = await burst(120);
      await bed.automations.answerBurst({
        id,
        burstAt,
        start: { kind: "all" },
      });

      await vi.waitFor(async () => {
        const { reading, queued } = await shown(id);
        expect(reading?.queued).toBe(119);
        expect(queued).toHaveLength(100);
        expect(queued[0]?.event?.title).toBe("Ticket 1");
      });
    });

    it("tells the pages what a look came to right after the user resumed, whatever it found", async () => {
      const id = await follows();
      await answered(id, REFUSED);
      const seen: (string | null)[] = [];
      const left = new AbortController();
      const watching = (async () => {
        for await (const _ of bed.automations.watch({ signal: left.signal })) {
          const { reading } = await shown(id);
          seen.push(
            reading?.stop?.reason ??
              (reading?.nextLookAt === null ? "looking" : "looked"),
          );
        }
      })();
      for (const [answer, last] of [
        [REFUSED, "key-refused"],
        [finds(0), "looked"],
      ] as const) {
        const look = Promise.withResolvers<TriggerAnswer>();
        reads.mockReturnValueOnce(look.promise);
        const answeredAtOnce = await bed.automations.resume(id);
        expect(answeredAtOnce?.reading).toMatchObject({
          stop: null,
          nextLookAt: null,
        });
        await vi.waitFor(() => {
          expect(seen.at(-1)).toBe("looking");
        });
        look.resolve(answer);
        await vi.waitFor(() => {
          expect(seen.at(-1)).toBe(last);
        });
      }
      left.abort();
      await watching;
    });

    it("cuts a long reason", async () => {
      const id = await follows();
      await answered(id, { kind: "broken", failure: "word ".repeat(500) });

      const { reading } = await shown(id);
      expect(reading?.failure?.problem?.length).toBeLessThanOrEqual(300);
    });

    it("says nothing of an automation on a schedule, and has nothing to say of one that is off", async () => {
      const { id: scheduled } = await createAutomation(bed);
      expect(await shown(scheduled)).toMatchObject({
        reading: null,
        askedEvents: [],
      });

      const id = await follows();
      await bed.automations.turn({ id, enabled: false });
      expect((await shown(id)).reading).toEqual({
        lookedAt: null,
        nextLookAt: null,
        failure: null,
        stop: null,
        queued: 0,
        asked: 0,
      });
    });

    it("counts the runs that wait, and says what each run is about", async () => {
      const id = await follows();
      await answered(id, finds(3));

      await vi.waitFor(async () => {
        expect((await shown(id)).reading?.queued).toBe(2);
      });
      const page = await bed.automations.listOccurrences({
        automationId: id,
        after: null,
        limit: 10,
      });
      expect(page).toMatchObject({
        occurrences: [{ event: { title: "Ticket 0" } }],
        total: 1,
      });
      const { queued } = await shown(id);
      expect(queued).toMatchObject([
        { status: "queued", event: { title: "Ticket 1" } },
        { status: "queued", event: { title: "Ticket 2" } },
      ]);
      const taskId = await vi.waitFor(async () => {
        const [run] = (await shown(id)).runs;
        expect(run?.task).not.toBeNull();
        return run?.task?.id ?? "";
      });
      await expect(
        bed.automations.runsOfTasks([taskId]),
      ).resolves.toMatchObject([
        { taskId, automationName: "Client report", eventTitle: "Ticket 0" },
      ]);
    });

    it("moves the pages when a look fails, and leaves them alone when it finds nothing", async () => {
      const id = await follows();
      const left = new AbortController();
      const moved = vi.fn();
      const watching = (async () => {
        for await (const { automationId } of bed.automations.watch({
          signal: left.signal,
        })) {
          moved(automationId);
        }
      })();

      await answered(id, finds(0));
      expect(moved).not.toHaveBeenCalled();
      const down: TriggerAnswer = { kind: "down", failure: "503" };
      await answered(id, down);
      await vi.waitFor(() => {
        expect(moved).toHaveBeenCalledTimes(1);
      });
      await answered(id, down);
      await vi.waitFor(() => {
        expect(moved).toHaveBeenCalledTimes(2);
      });
      bed.network.goOffline();
      bed.clock.advance(MINUTE);
      await answered(id, down);
      await vi.waitFor(() => {
        expect(moved).toHaveBeenCalledTimes(3);
      });
      await answered(id, down);
      await answered(id, down);
      expect(moved).toHaveBeenCalledTimes(3);
      left.abort();
      await watching;
    });

    it("answers a look the user asked for with what it came to", async () => {
      const id = await follows();
      bed.clock.advance(1000);
      reads.mockResolvedValueOnce(REFUSED);

      const after = await bed.automations.lookNow(id);

      expect(after?.reading).toMatchObject({
        lookedAt: bed.clock.now(),
        stop: { reason: "key-refused", problem: "401" },
      });
    });
  });
});
