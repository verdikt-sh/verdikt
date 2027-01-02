import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import {
  TRIGGER_EVENT_REPOSITORY,
  type TriggerEventRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-event/trigger-event.repository.port";
import {
  TRIGGER_READING_REPOSITORY,
  type TriggerReadingRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-reading/trigger-reading.repository.port";
import type { ToolStart } from "@repo/core/modules/automation/domain/automation/automation.types";
import type { TriggerReadingAggregate } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.aggregate";
import { TriggerQueueService } from "@repo/core/modules/automation/services/trigger-queue/trigger-queue.service";
import {
  type ReadTriggerInput,
  ToolService,
  type TriggerAnswer,
} from "@repo/core/modules/tool/tool.service";
import {
  type AutomationBed,
  bootAutomations,
  createAutomation,
  TOOL_START,
} from "@repo/core/test-utils/automation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = new Date("2027-01-04T06:00:00.000Z");
type Read = Extract<TriggerAnswer, { kind: "read" }>;
type FoundEvent = Read["events"][number];

const NONE: Read = { kind: "read", me: "u1", events: [] };
const MINE: ToolStart = {
  ...TOOL_START,
  whose: { kind: "mine" },
  fills: { inputs: {}, launchText: null },
};

function event(id: string, given: Partial<FoundEvent> = {}): FoundEvent {
  return {
    id,
    title: `Ticket ${id}`,
    at: null,
    by: { id: "u1", name: "Ana" },
    fields: { url: `https://example.test/${id}` },
    ...given,
  };
}

function finds(...ids: string[]): Read {
  return { ...NONE, events: ids.map((id) => event(id)) };
}

function many(count: number, prefix = "many"): string[] {
  return Array.from(
    { length: count },
    (_, index) => `${prefix}-${String(index)}`,
  );
}

function settled(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 30);
  });
}

describe("TriggerFollowService", () => {
  let bed: AutomationBed;
  let automations: AutomationRepositoryPort;
  let occurrences: OccurrenceRepositoryPort;
  let events: TriggerEventRepositoryPort;
  let readings: TriggerReadingRepositoryPort;
  let isOpen: boolean;
  const reads = vi.fn<(input: ReadTriggerInput) => Promise<TriggerAnswer>>();

  beforeEach(async () => {
    reads.mockReset().mockResolvedValue(NONE);
    bed = await bootAutomations();
    isOpen = true;
    bed.clock.set(START);
    automations = bed.module.get<symbol, AutomationRepositoryPort>(
      AUTOMATION_REPOSITORY,
      { strict: false },
    );
    occurrences = bed.module.get<symbol, OccurrenceRepositoryPort>(
      OCCURRENCE_REPOSITORY,
      { strict: false },
    );
    events = bed.module.get<symbol, TriggerEventRepositoryPort>(
      TRIGGER_EVENT_REPOSITORY,
      { strict: false },
    );
    readings = bed.module.get<symbol, TriggerReadingRepositoryPort>(
      TRIGGER_READING_REPOSITORY,
      { strict: false },
    );
    vi.spyOn(
      bed.module.get(ToolService, { strict: false }),
      "readTrigger",
    ).mockImplementation(reads);
    vi.spyOn(
      bed.module.get(TriggerQueueService, { strict: false }),
      "follow",
    ).mockResolvedValue();
  });

  async function close(): Promise<void> {
    if (isOpen) {
      isOpen = false;
      await bed.module.close();
    }
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    await close();
  });

  async function readingOf(id: string): Promise<TriggerReadingAggregate> {
    const reading = await readings.getById(id);
    if (reading === null) {
      throw new Error("the automation was never looked at");
    }
    return reading;
  }

  async function lookedAt(id: string): Promise<TriggerReadingAggregate> {
    return vi.waitFor(async () => {
      const reading = await readingOf(id);
      expect(reading.lookedAt).toEqual(bed.clock.now());
      return reading;
    });
  }

  async function follows(starts: ToolStart = MINE): Promise<string> {
    await bed.automations.recovered();
    const { id } = await createAutomation(bed, { starts });
    await lookedAt(id);
    return id;
  }

  async function passes(
    id: string,
    ms = MINUTE,
  ): Promise<TriggerReadingAggregate> {
    bed.clock.advance(ms);
    return lookedAt(id);
  }

  async function answered(
    id: string,
    { after = MINUTE, ...answer }: TriggerAnswer & { after?: number },
  ): Promise<TriggerReadingAggregate> {
    reads.mockResolvedValueOnce(answer);
    return passes(id, after);
  }

  async function runs() {
    const found = await occurrences.findAll();
    return found.map(({ state, trigger, reason }) => ({
      state,
      trigger,
      reason,
    }));
  }

  async function statesOf(): Promise<Record<string, string>> {
    return Object.fromEntries(
      (await events.findAll()).map(({ key, state }) => [key, state]),
    );
  }

  async function keysOf(
    found: readonly { event: { id: string } | null }[],
  ): Promise<(string | null)[]> {
    const known = new Map(
      (await events.findAll()).map(({ id, key }) => [id, key]),
    );
    return found.map((one) => known.get(one.event?.id ?? "") ?? null);
  }

  async function savedWith(id: string, starts: ToolStart): Promise<void> {
    bed.clock.advance(1000);
    await bed.automations.update({
      id,
      name: "Client report",
      flow: { level: "project", name: "report" },
      repoId: bed.repoId,
      launchText: null,
      inputs: { client: "acme" },
      agent: null,
      starts,
    });
    await lookedAt(id);
  }

  describe("a look", () => {
    it("notes what is there at the first reading, then queues one run for each new event, launching none", async () => {
      reads.mockResolvedValueOnce(finds("old"));
      const id = await follows();
      expect(await runs()).toEqual([]);

      await answered(id, finds("old", "new"));

      expect(await statesOf()).toEqual({ old: "known", new: "counted" });
      const [run] = await occurrences.findAll();
      const [found] = await events.findKnown(id, ["new"]);
      expect(run).toMatchObject({
        automationId: id,
        state: "queued",
        trigger: "event",
        eventId: found?.id,
      });
      expect(found).toMatchObject({
        title: "Ticket new",
        by: { id: "u1", name: "Ana" },
        fields: { url: "https://example.test/new" },
      });

      await answered(id, finds("new", "old"));
      await settled();
      expect(await runs()).toHaveLength(1);
      expect((await bed.automations.get(id))?.lastRun).toBeNull();
      expect((await bed.automations.get(id))?.queued).toMatchObject([
        { status: "queued", task: null },
      ]);
    });

    it("gives the tool its values, and since when: 24 hours at first, then 10 minutes before the last good look", async () => {
      const id = await follows();
      await answered(id, { kind: "down", failure: "It is down." });
      await passes(id);

      expect(reads.mock.calls.map(([input]) => input)).toEqual([
        {
          tool: { level: "personal", name: "ready-tickets" },
          values: { team: ["platform"] },
          since: new Date(START.getTime() - DAY),
        },
        expect.objectContaining({
          since: new Date(START.getTime() - 10 * MINUTE),
        }),
        expect.objectContaining({
          since: new Date(START.getTime() - 10 * MINUTE),
        }),
      ]);
    });

    it("cannot use an answer that does not say whose key it is when only mine count", async () => {
      const id = await follows();
      const reading = await answered(id, { ...finds("new"), me: null });

      expect(reading).toMatchObject({ failure: "broken", tries: 1 });
      expect(await statesOf()).toEqual({});
    });

    it("writes nothing but the reading when it finds nothing new", async () => {
      const id = await follows();
      await answered(id, finds("new"));
      const [first] = await events.findAll();
      const changed = vi.fn();
      const left = new AbortController();
      const watching = (async () => {
        for await (const change of bed.automations.watch({
          signal: left.signal,
        })) {
          changed(change);
        }
      })();

      await answered(id, { ...finds("new"), after: HOUR });
      expect((await events.findAll())[0]?.lastSeenAt).toEqual(
        first?.lastSeenAt,
      );
      expect(changed).not.toHaveBeenCalled();
      left.abort();
      await watching;

      await answered(id, { ...finds("new"), after: DAY });
      expect((await events.findAll())[0]?.lastSeenAt).toEqual(bed.clock.now());
    });

    it("asks about more than 20 at once and looks no more until it is resumed", async () => {
      const id = await follows();
      const reading = await answered(id, finds(...many(21)));

      expect(reading).toMatchObject({ stop: "burst", nextLookAt: null });
      expect(new Set(Object.values(await statesOf()))).toEqual(
        new Set(["asked"]),
      );
      expect(await runs()).toEqual([]);
    });

    it("starts the 20 newest after the computer slept, and lists the rest", async () => {
      const id = await follows();
      reads.mockResolvedValueOnce(finds(...many(25)));
      bed.clock.advance(5 * HOUR);
      await bed.automations.woke();
      const reading = await vi.waitFor(async () => {
        expect(await runs()).toHaveLength(20);
        return readingOf(id);
      });

      expect(reading.stop).toBeNull();
      expect(
        Object.values(await statesOf()).filter((state) => state === "too-old"),
      ).toHaveLength(5);
    });
  });

  describe("more than 20 after a time it could not look", () => {
    it("asks once a service is back that was down for hours", async () => {
      const id = await follows();
      for (const wait of [1, 1, 2, 4, 8, 15, 15, 15]) {
        await answered(id, {
          kind: "down",
          failure: "Down.",
          after: wait * MINUTE,
        });
      }

      const reading = await answered(id, {
        ...finds(...many(25)),
        after: 15 * MINUTE,
      });

      expect(reading.stop).toBe("burst");
      expect(await runs()).toEqual([]);
    });

    it("asks once the user resumed it, however late", async () => {
      const id = await follows();
      await answered(id, { kind: "key-refused", failure: "Refused." });
      bed.clock.advance(5 * HOUR);
      reads.mockResolvedValueOnce(finds(...many(25)));
      await bed.automations.resume(id);

      expect(await lookedAt(id)).toMatchObject({ stop: "burst" });
      expect(await runs()).toEqual([]);
    });

    it("asks again once a burst is answered late", async () => {
      const id = await follows();
      const { stoppedAt } = await answered(id, finds(...many(21)));
      bed.clock.advance(5 * HOUR);
      reads.mockResolvedValueOnce(finds(...many(25, "later")));
      await bed.automations.answerBurst({
        id,
        burstAt: stoppedAt ?? START,
        start: { kind: "none" },
      });

      expect(await lookedAt(id)).toMatchObject({ stop: "burst" });
      expect(await runs()).toEqual([]);
    });
  });

  describe("events of the same time", () => {
    it("wait in the order the tool printed them, and the history lists the last one first", async () => {
      const id = await follows();
      const keys = many(12);
      await answered(id, finds(...keys));

      expect(
        await keysOf((await bed.automations.get(id))?.queued ?? []),
      ).toEqual(keys);
      const all = await occurrences.findAll();
      for (const run of all) {
        run.skipped("by-you", bed.clock.now());
      }
      await occurrences.save(all);
      const seen: (string | null)[] = [];
      let after: { namedAt: Date; id: string } | null = null;
      do {
        const page: Awaited<
          ReturnType<typeof bed.automations.listOccurrences>
        > = await bed.automations.listOccurrences({
          automationId: id,
          after,
          limit: 5,
        });
        seen.push(...(await keysOf(page.occurrences)));
        after = page.next;
      } while (after !== null);
      expect(seen).toEqual(keys.toReversed());
      expect(
        await keysOf([
          (await bed.automations.get(id))?.lastRun ?? { event: null },
        ]),
      ).toEqual([keys.at(-1)]);
    });

    it("are asked about with the last one first, and queued as printed", async () => {
      const id = await follows();
      const keys = many(24);
      const { stoppedAt } = await answered(id, finds(...keys));
      const asked = (await bed.automations.get(id))?.askedEvents ?? [];
      expect(await keysOf(asked.map((event_) => ({ event: event_ })))).toEqual(
        keys.toReversed(),
      );

      await bed.automations.answerBurst({
        id,
        burstAt: stoppedAt ?? START,
        start: { kind: "all" },
      });
      expect(
        await keysOf((await bed.automations.get(id))?.queued ?? []),
      ).toEqual(keys);
    });

    it("keep the 20 printed last after the computer slept", async () => {
      const id = await follows();
      const keys = many(25);
      reads.mockResolvedValueOnce(finds(...keys));
      bed.clock.advance(5 * HOUR);
      await bed.automations.woke();
      await lookedAt(id);

      expect(
        await keysOf((await bed.automations.get(id))?.queued ?? []),
      ).toEqual(keys.slice(5));
    });
  });

  describe("a look that fails", () => {
    it("tries again every minute while there is no network, and soon after it is back", async () => {
      const id = await follows();
      for (const wait of [1, 1, 2, 4]) {
        await answered(id, {
          kind: "down",
          failure: "Down.",
          after: wait * MINUTE,
        });
      }
      bed.network.goOffline();
      await passes(id, 8 * MINUTE);
      for (let minute = 0; minute < 5; minute += 1) {
        expect(await passes(id)).toMatchObject({ failure: "offline" });
      }

      bed.network.goOnline();
      const down = await answered(id, { kind: "down", failure: "Down." });
      expect(down.nextLookAt).toEqual(
        new Date(bed.clock.now().getTime() + MINUTE),
      );
    });

    it("runs no tool while there is no network, and looks again later", async () => {
      const id = await follows();
      reads.mockClear();
      bed.network.goOffline();
      const reading = await passes(id);

      expect(reads).not.toHaveBeenCalled();
      expect(reading).toMatchObject({ failure: "offline", stop: null });

      bed.network.goOnline();
      expect(await passes(id)).toMatchObject({ failure: null, tries: 0 });
      expect(reads).toHaveBeenCalledOnce();
    });

    it("blames the network when it went away while the tool ran", async () => {
      const id = await follows();
      reads.mockImplementationOnce(() => {
        bed.network.goOffline();
        return Promise.resolve({ kind: "broken", failure: "Exit code 6." });
      });

      expect(await passes(id)).toMatchObject({ failure: "offline" });
    });

    it("looks at once when the computer wakes, however long it was to wait", async () => {
      const id = await follows();
      for (const wait of [1, 1, 2, 4]) {
        await answered(id, {
          kind: "down",
          failure: "Down.",
          after: wait * MINUTE,
        });
      }
      expect((await readingOf(id)).tries).toBe(4);

      bed.clock.advance(MINUTE);
      reads.mockResolvedValueOnce({ kind: "down", failure: "Down." });
      await bed.automations.woke();

      expect(await lookedAt(id)).toMatchObject({ tries: 1 });
    });

    it.each<{ answer: TriggerAnswer; stop: string }>([
      {
        answer: { kind: "key-refused", failure: "Refused." },
        stop: "key-refused",
      },
      {
        answer: { kind: "not-run", reason: "missing", failure: "Gone." },
        stop: "tool-missing",
      },
      {
        answer: { kind: "not-run", reason: "changed", failure: "Changed." },
        stop: "tool-changed",
      },
      {
        answer: { kind: "not-run", reason: "untrusted", failure: "New." },
        stop: "tool-untrusted",
      },
      {
        answer: { kind: "not-run", reason: "secret-missing", failure: "Key." },
        stop: "secret-missing",
      },
    ])("stops on $stop until the user resumes it", async ({ answer, stop }) => {
      const id = await follows();
      expect(await answered(id, answer)).toMatchObject({
        stop,
        stoppedAt: bed.clock.now(),
      });
      reads.mockClear();

      bed.clock.advance(HOUR);
      await bed.automations.woke();
      await bed.automations.lookNow(id);
      expect(reads).not.toHaveBeenCalled();

      reads.mockResolvedValueOnce(finds("meanwhile"));
      await bed.automations.resume(id);
      expect(await lookedAt(id)).toMatchObject({
        stop: null,
        resumedAt: bed.clock.now(),
      });
      expect(reads.mock.lastCall?.[0].since).toEqual(
        new Date(START.getTime() - 10 * MINUTE),
      );
      expect(await statesOf()).toEqual({ meanwhile: "counted" });
    });

    it("treats a tool of the project as a missing one", async () => {
      await bed.automations.recovered();
      const { id } = await createAutomation(bed, { starts: MINE });
      await lookedAt(id);
      reads.mockClear();
      const automation = await automations.getById(id);
      if (automation === null) {
        throw new Error("the automation is not there");
      }
      bed.clock.advance(1000);
      automation.change(
        {
          name: automation.name,
          flow: automation.flow,
          repo: automation.repo,
          launchText: null,
          inputs: automation.inputs,
          agent: null,
          starts: { ...MINE, tool: { level: "project", name: "shared" } },
        },
        bed.clock.now(),
      );
      await automations.save(automation);
      await bed.automations.lookNow(id);

      expect(await readingOf(id)).toMatchObject({ stop: "tool-missing" });
      expect(reads).not.toHaveBeenCalled();
    });

    it("waits a minute after an error of its own, and looks again", async () => {
      const id = await follows();
      vi.spyOn(automations, "insertFound").mockRejectedValueOnce(
        new Error("the disk is full"),
      );
      reads.mockClear();
      reads.mockResolvedValue(finds("new"));
      bed.clock.advance(MINUTE);
      await vi.waitFor(() => {
        expect(JSON.stringify(bed.logger)).toContain(
          "the trigger of an automation was not looked at",
        );
      });
      await settled();
      expect(reads).toHaveBeenCalledOnce();
      expect(await statesOf()).toEqual({});

      await passes(id);
      expect(await statesOf()).toEqual({ new: "counted" });
    });
  });

  describe("when it looks", () => {
    it("sets no timer while no tool starts an automation", async () => {
      await createAutomation(bed);
      const triggered = vi.spyOn(automations, "findTriggered");
      await bed.automations.recovered();
      const { length } = triggered.mock.calls;
      bed.clock.advance(DAY);
      await settled();

      expect(length).toBeGreaterThan(0);
      expect(triggered.mock.calls).toHaveLength(length);
      expect(reads).not.toHaveBeenCalled();
    });

    it("looks when the app starts, and does not before", async () => {
      const { id } = await createAutomation(bed, { starts: MINE });
      await settled();
      expect(reads).not.toHaveBeenCalled();

      await bed.automations.recovered();
      await lookedAt(id);
      expect(reads).toHaveBeenCalledOnce();
    });

    it("looks every so many minutes", async () => {
      const id = await follows({ ...MINE, everyMinutes: 5 });
      reads.mockClear();
      bed.clock.advance(4 * MINUTE);
      await settled();
      expect(reads).not.toHaveBeenCalled();

      await passes(id);
      expect(reads).toHaveBeenCalledOnce();
    });

    it("never looks twice at once at one automation, and lets a slow tool delay no other", async () => {
      const slow = await follows();
      const answer = Promise.withResolvers<TriggerAnswer>();
      reads
        .mockReset()
        .mockImplementation(({ tool }) =>
          tool.name === "ready-tickets"
            ? answer.promise
            : Promise.resolve(NONE),
        );
      const { id: quick } = await createAutomation(bed, {
        name: "Quick",
        starts: { ...MINE, tool: { level: "personal", name: "quick" } },
      });
      await lookedAt(quick);

      for (let minute = 0; minute < 3; minute += 1) {
        await passes(quick);
      }
      const now = bed.automations.lookNow(slow);
      await settled();
      const slowReads = () =>
        reads.mock.calls.filter(([{ tool }]) => tool.name === "ready-tickets");
      expect(slowReads()).toHaveLength(1);

      answer.resolve(finds("late"));
      await now;
      expect(slowReads()).toHaveLength(2);
      expect(await statesOf()).toEqual({ late: "counted" });
    });
  });

  describe("many triggers at once", () => {
    const names = Array.from(
      { length: 7 },
      (_, index) => `tool-${String(index)}`,
    );

    it("runs 4 looks at a time when the app starts or wakes, and one the user asks for at once", async () => {
      const ids = new Map<string, string>();
      for (const name of names) {
        const { id } = await createAutomation(bed, {
          name,
          starts: { ...MINE, tool: { level: "personal", name } },
        });
        ids.set(name, id);
        bed.clock.advance(1);
      }
      const running = new Map<string, PromiseWithResolvers<TriggerAnswer>>();
      const looked: string[] = [];
      reads.mockReset().mockImplementation(({ tool }) => {
        const answer = Promise.withResolvers<TriggerAnswer>();
        running.set(tool.name, answer);
        looked.push(tool.name);
        return answer.promise.finally(() => running.delete(tool.name));
      });
      const finish = (name: string) => {
        running.get(name)?.resolve(NONE);
      };

      await bed.automations.recovered();
      await settled();
      expect([...running.keys()]).toEqual(names.slice(0, 4));

      const last = names.at(-1) ?? "";
      const now = bed.automations.lookNow(ids.get(last) ?? "");
      await vi.waitFor(() => {
        expect(running.has(last)).toBe(true);
      });
      finish(last);
      await now;
      await settled();
      expect(running.size).toBe(4);

      finish("tool-0");
      await vi.waitFor(() => {
        expect([...running.keys()]).toEqual([
          "tool-1",
          "tool-2",
          "tool-3",
          "tool-4",
        ]);
      });
      for (const name of names.slice(1, 6)) {
        await vi.waitFor(() => {
          expect(running.has(name)).toBe(true);
        });
        finish(name);
      }
      await settled();
      expect(looked.toSorted()).toEqual(names);

      looked.length = 0;
      bed.clock.advance(1000);
      await bed.automations.woke();
      await settled();
      expect(running.size).toBe(4);
      while (running.size > 0) {
        for (const name of running.keys()) {
          finish(name);
        }
        await settled();
      }
      expect(looked.toSorted()).toEqual(names);
    });

    it("lets the one that waited longest go first, so that quick rhythms starve none", async () => {
      await bed.automations.recovered();
      const slow = await createAutomation(bed, {
        name: "Slow",
        starts: { ...MINE, tool: { level: "personal", name: "slow" } },
      });
      await lookedAt(slow.id);
      bed.clock.advance(1000);
      for (const name of names) {
        const { id } = await createAutomation(bed, {
          name,
          starts: { ...MINE, tool: { level: "personal", name } },
        });
        await lookedAt(id);
      }
      const looked: string[] = [];
      reads.mockReset().mockImplementation(({ tool }) => {
        looked.push(tool.name);
        return Promise.withResolvers<TriggerAnswer>().promise;
      });
      bed.clock.advance(MINUTE);
      await settled();

      expect(looked).toHaveLength(4);
      expect(looked[0]).toBe("slow");
    });
  });

  describe("an automation that changes", () => {
    it.each<[string, ToolStart]>([
      ["its tool", { ...MINE, tool: { level: "personal", name: "other" } }],
      ["the values of its tool", { ...MINE, values: { team: "web" } }],
    ])(
      "takes an event for a new one after a change of %s, even with the id of an old one",
      async (_what, starts) => {
        const id = await follows();
        await answered(id, finds("1", "2"));
        const before = (await bed.automations.get(id))?.queued ?? [];

        await savedWith(id, starts);
        await answered(id, finds("1", "3"));

        const queued = (await bed.automations.get(id))?.queued ?? [];
        expect(queued.map(({ event: about }) => about?.title)).toEqual([
          "Ticket 1",
          "Ticket 2",
          "Ticket 1",
          "Ticket 3",
        ]);
        expect(queued.slice(0, 2)).toEqual(before);
      },
    );

    it("takes an event for a new one when the values changed while it was off", async () => {
      const id = await follows();
      await answered(id, finds("1"));
      await bed.automations.turn({ id, enabled: false });
      bed.clock.advance(1000);
      await bed.automations.update({
        id,
        name: "Client report",
        flow: { level: "project", name: "report" },
        repoId: bed.repoId,
        launchText: null,
        inputs: { client: "acme" },
        agent: null,
        starts: { ...MINE, values: { team: "web" } },
      });
      bed.clock.advance(1000);
      await bed.automations.turn({ id, enabled: true });
      await lookedAt(id);
      await answered(id, finds("1"));

      expect((await bed.automations.get(id))?.queued).toMatchObject([
        { event: { title: "Ticket 1" } },
      ]);
    });

    it("reads for the first time again once turned off then on, and sets its queue aside", async () => {
      const id = await follows();
      await answered(id, finds("queued"));
      await bed.automations.turn({ id, enabled: false });
      expect(await runs()).toEqual([
        { state: "skipped", trigger: "event", reason: "by-you" },
      ]);
      reads.mockClear();
      bed.clock.advance(HOUR);
      await settled();
      expect(reads).not.toHaveBeenCalled();

      reads.mockResolvedValueOnce(finds("while off", "queued"));
      await bed.automations.turn({ id, enabled: true });
      await lookedAt(id);

      expect(await statesOf()).toEqual({
        queued: "counted",
        "while off": "known",
      });
      expect(await runs()).toHaveLength(1);
    });

    it("sets the queue of a deleted one aside", async () => {
      const id = await follows();
      await answered(id, finds("queued"));
      await bed.automations.remove(id);

      expect(await runs()).toEqual([
        { state: "skipped", trigger: "event", reason: "by-you" },
      ]);
    });

    it("throws the answer of a look away when it was turned off or changed meanwhile", async () => {
      const id = await follows();
      const answer = Promise.withResolvers<TriggerAnswer>();
      reads.mockReset().mockReturnValueOnce(answer.promise);
      bed.clock.advance(MINUTE);
      await vi.waitFor(() => {
        expect(reads).toHaveBeenCalledOnce();
      });
      bed.clock.advance(1000);
      await bed.automations.turn({ id, enabled: false });
      answer.resolve(finds("too late"));
      await settled();

      expect(await statesOf()).toEqual({});
      expect(await readings.getById(id)).toBeNull();
      expect(await runs()).toEqual([]);
    });
  });

  describe("quitting", () => {
    it("writes nothing when the app closes while the tool runs, and asks from the same time after", async () => {
      const id = await follows();
      const answer = Promise.withResolvers<TriggerAnswer>();
      reads.mockReset().mockReturnValueOnce(answer.promise);
      bed.clock.advance(MINUTE);
      await vi.waitFor(() => {
        expect(reads).toHaveBeenCalledOnce();
      });
      const before = await readingOf(id);
      const insert = vi.spyOn(automations, "insertFound");

      await close();
      answer.resolve(finds("new"));
      await settled();

      expect(insert).not.toHaveBeenCalled();
      expect(before.sinceAt(bed.clock.now())).toEqual(
        new Date(START.getTime() - 10 * MINUTE),
      );
    });

    it("keeps the queue when the app starts again, and queues nothing twice", async () => {
      const id = await follows();
      await answered(id, finds("queued"));

      reads.mockResolvedValueOnce(finds("queued"));
      bed.clock.advance(1000);
      await bed.automations.recovered();
      await lookedAt(id);

      expect(await runs()).toEqual([
        { state: "queued", trigger: "event", reason: null },
      ]);
    });

    it("does not look again at once when the tool says the app is closing", async () => {
      const id = await follows();
      reads.mockClear();
      reads.mockResolvedValue({ kind: "stopped" });
      bed.clock.advance(MINUTE);
      await settled();

      expect(reads).toHaveBeenCalledOnce();
      expect((await readingOf(id)).lookedAt).toEqual(START);
    });
  });
});
