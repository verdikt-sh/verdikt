import { setImmediate } from "node:timers/promises";

import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import { AutomationRecheckService } from "@repo/core/modules/automation/services/automation-recheck/automation-recheck.service";
import { AutomationTurnService } from "@repo/core/modules/automation/services/automation-turn/automation-turn.service";
import { OccurrenceLaunchService } from "@repo/core/modules/automation/services/occurrence-launch/occurrence-launch.service";
import { ScheduleDueService } from "@repo/core/modules/automation/services/schedule-due/schedule-due.service";
import {
  LETS_PASS_MS,
  ScheduleFollowService,
} from "@repo/core/modules/automation/services/schedule-follow/schedule-follow.service";
import { ScheduleService } from "@repo/core/modules/automation/services/schedule/schedule.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  type AutomationBed,
  bootAutomations,
  createAutomation,
  REPORT,
  trustScripts,
} from "@repo/core/test-utils/automation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const EVERY_MINUTE = "* * * * *";

function at(text: string): Date {
  return new Date(text);
}

async function settles(): Promise<void> {
  for (let turn = 0; turn < 50; turn += 1) {
    await setImmediate();
  }
}

describe("ScheduleFollowService", () => {
  let bed: AutomationBed;
  let occurrences: OccurrenceRepositoryPort;
  let automations: AutomationRepositoryPort;

  beforeEach(async () => {
    bed = await bootAutomations();
    bed.clock.moveTo("UTC");
    bed.clock.set(at("2027-01-04T06:00Z"));
    occurrences = bed.module.get<symbol, OccurrenceRepositoryPort>(
      OCCURRENCE_REPOSITORY,
    );
    automations = bed.module.get<symbol, AutomationRepositoryPort>(
      AUTOMATION_REPOSITORY,
    );
    await trustScripts(bed);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  async function rows(): Promise<OccurrenceAggregate[]> {
    const all = await occurrences.findAll();
    if (all.some(({ state }) => state === "starting")) {
      throw new Error("a run is still starting");
    }
    return all.toSorted((a, b) => a.namedAt.getTime() - b.namedAt.getTime());
  }

  function launched(count: number): Promise<OccurrenceAggregate[]> {
    return vi.waitFor(async () => {
      const all = await rows();
      expect(all).toHaveLength(count);
      return all;
    });
  }

  async function passes(ms: number): Promise<void> {
    for (let left = ms; left > 0; left -= 15 * MINUTE) {
      bed.clock.advance(Math.min(left, 15 * MINUTE));
      await looked();
    }
  }

  async function looked(): Promise<void> {
    await bed.automations.turn({
      id: (await automations.findFollowed())[0]?.id ?? "",
      enabled: true,
    });
    await vi.waitFor(async () => {
      for (const { checkedUntil } of await automations.findFollowed()) {
        expect(checkedUntil).toEqual(bed.clock.now());
      }
    });
  }

  async function sleeps(ms: number): Promise<void> {
    bed.clock.advance(ms);
    await bed.automations.woke();
  }

  async function pausedAutomation(): Promise<string> {
    const { id } = await createAutomation(bed);
    await bed.automations.recovered();
    bed.putFlow("report", "steps: nothing\n");
    await sleeps(2 * HOUR);
    expect(await launched(1)).toMatchObject([
      { state: "skipped", reason: "paused" },
    ]);
    return id;
  }

  describe("on time", () => {
    it("starts the run of its hour, named after it, then the next day's", async () => {
      await bed.automations.recovered();
      const { id } = await createAutomation(bed);

      await passes(2 * HOUR);

      expect(await launched(1)).toMatchObject([
        {
          automationId: id,
          trigger: "schedule",
          lateReason: null,
          scheduledFor: at("2027-01-04T08:00Z"),
          namedAt: at("2027-01-04T08:00Z"),
          state: "started",
        },
      ]);
      await passes(DAY);
      expect((await launched(2))[1]).toMatchObject({
        trigger: "schedule",
        scheduledFor: at("2027-01-05T08:00Z"),
      });
    });

    it("sets its timer on the next hour, 15 minutes away at most", async () => {
      const timer = vi.spyOn(bed.clock, "timer");
      const { id } = await createAutomation(bed);
      expect(timer).not.toHaveBeenCalled();

      await bed.automations.recovered();
      expect(timer.mock.lastCall?.[0]).toEqual(at("2027-01-04T06:15Z"));

      bed.clock.set(at("2027-01-04T07:50Z"));
      await bed.automations.turn({ id, enabled: false });
      await bed.automations.turn({ id, enabled: true });
      await vi.waitFor(() => {
        expect(timer.mock.lastCall?.[0]).toEqual(at("2027-01-04T08:00Z"));
      });
    });

    it("runs nothing for a schedule turned off, and nothing of the past once it is on", async () => {
      await bed.automations.recovered();
      const { id } = await createAutomation(bed);
      await bed.automations.turn({ id, enabled: false });
      await sleeps(2 * DAY);
      await bed.automations.turn({ id, enabled: true });
      await bed.automations.woke();

      expect(await rows()).toEqual([]);
    });

    it("keeps no timer once the module stopped", async () => {
      const stopped = await bootAutomations();
      await stopped.automations.recovered();
      const timer = vi.spyOn(stopped.clock, "timer");
      const late = vi.spyOn(
        stopped.module.get<symbol, AutomationRepositoryPort>(
          AUTOMATION_REPOSITORY,
        ),
        "findFollowed",
      );
      await stopped.module.close();
      stopped.clock.advance(DAY);
      await stopped.automations.woke();

      expect(late).not.toHaveBeenCalled();
      expect(timer).not.toHaveBeenCalled();
    });

    describe("when several are due", () => {
      const SERVER = "git@example.com:northwind";
      let fetches: Map<string, PromiseWithResolvers<boolean>[]>;
      let starting: string[];
      let atOnce: number[];
      let creating: PromiseWithResolvers<void>;

      beforeEach(async () => {
        fetches = new Map();
        starting = [];
        atOnce = [];
        creating = Promise.withResolvers<void>();
        vi.spyOn(bed.module.get(RepoService), "freshStart").mockImplementation(
          ({ name }) => {
            const fetch = Promise.withResolvers<boolean>();
            fetches.set(name, [...(fetches.get(name) ?? []), fetch]);
            return fetch.promise;
          },
        );
        const tasks = bed.module.get(TaskService);
        const create = tasks.create.bind(tasks);
        let now = 0;
        vi.spyOn(tasks, "create").mockImplementation(async (props, options) => {
          now += 1;
          atOnce.push(now);
          starting.push(options.title?.split(" ")[0] ?? "");
          await creating.promise;
          const made = await create(props, options);
          now -= 1;
          return made;
        });
        await bed.automations.recovered();
      });

      async function dueOn(name: string, server = SERVER): Promise<string> {
        bed.clock.advance(1);
        const root = `/code/${name}`;
        const { id: repoId } = await bed.addRepo({
          root,
          originUrl: `${server}/${name}.git`,
        });
        bed.flowDisk.put(`${root}/.verdikt/flows`, [
          { name: "report", text: REPORT },
        ]);
        bed.flowDisk.putScripts(root, {
          "scripts/fetch.sh": "#!/bin/sh\necho fetch\n",
        });
        await trustScripts({ ...bed, repoId });
        const { id } = await createAutomation(bed, { name, repoId });
        return id;
      }

      function fetching(...names: string[]): Promise<void> {
        return vi.waitFor(() => {
          expect([...fetches.keys()].toSorted()).toEqual(names.toSorted());
        });
      }

      function fetched(name: string, brought = true): void {
        fetches.get(name)?.at(-1)?.resolve(brought);
      }

      function started(...names: string[]): Promise<void> {
        return vi.waitFor(() => {
          expect(starting).toEqual(names);
        });
      }

      it("starts them in the order they were created when their fetches end in the same moment", async () => {
        const names = ["a", "b", "c", "d", "e", "f"];
        for (const name of names) {
          await dueOn(name);
        }
        creating.resolve();

        await sleeps(2 * HOUR);
        await fetching("a", "b", "c", "d");
        for (const name of ["d", "c", "b", "a"]) {
          fetched(name);
          await settles();
        }
        await fetching(...names);
        fetched("f");
        await settles();
        fetched("e");

        await launched(6);
        expect(starting).toEqual(names);
      });

      it("fetches their repos together, then starts them one after the other, the first created first among those fetched", async () => {
        await dueOn("one");
        await dueOn("two");
        await dueOn("three");

        await sleeps(2 * HOUR);
        await fetching("one", "two", "three");
        expect(starting).toEqual([]);
        fetched("three");
        await settles();
        expect(starting).toEqual([]);
        bed.clock.advance(LETS_PASS_MS);
        await started("three");
        fetched("two");
        fetched("one");
        await settles();
        expect(starting).toEqual(["three"]);
        creating.resolve();

        await launched(3);
        expect(starting).toEqual(["three", "one", "two"]);
        expect(atOnce).toEqual([1, 1, 1]);
      });

      it("holds none of them behind a remote that stays silent", async () => {
        await dueOn("silent");
        await dueOn("one");
        await dueOn("two");
        creating.resolve();

        await sleeps(2 * HOUR);
        await fetching("silent", "one", "two");
        fetched("one");
        fetched("two");
        await settles();
        bed.clock.advance(LETS_PASS_MS);

        await vi.waitFor(async () => {
          expect(await occurrences.findStarting()).toMatchObject([
            { automationName: "silent" },
          ]);
        });
        fetched("silent");
        await launched(3);
      });

      it("fetches four at once from one server, and those of another beside them", async () => {
        for (const name of ["a", "b", "c", "d", "e"]) {
          await dueOn(name);
        }
        await dueOn("apart", "git@example.org:northwind");
        creating.resolve();

        await sleeps(2 * HOUR);
        await fetching("a", "b", "c", "d", "apart");
        await settles();
        expect(fetches.size).toBe(5);

        fetched("c");
        await fetching("a", "b", "c", "d", "apart", "e");
        for (const name of ["a", "b", "c", "d", "apart", "e"]) {
          fetched(name);
        }
        await launched(6);
      });

      it("fetches again five seconds later what failed, without holding the others, and starts it even when it fails twice", async () => {
        await dueOn("one");
        await dueOn("two");
        creating.resolve();
        await sleeps(2 * HOUR);
        await fetching("one", "two");

        fetched("one", false);
        fetched("two");
        await settles();
        bed.clock.advance(LETS_PASS_MS);
        await started("two");
        await settles();
        expect(fetches.get("one")).toHaveLength(1);
        bed.clock.advance(5000);
        await vi.waitFor(() => {
          expect(fetches.get("one")).toHaveLength(2);
        });
        fetched("one", false);

        await started("two", "one");
        await launched(2);
      });

      it("starts as it is now one changed while it waits for its turn, and nothing for one removed", async () => {
        await dueOn("one");
        const changed = await dueOn("two");
        const removed = await dueOn("three");
        await sleeps(2 * HOUR);
        await fetching("one", "two", "three");
        fetched("one");
        await started("one");
        fetched("two");
        fetched("three");
        await settles();

        bed.clock.advance(1000);
        await bed.automations.update({
          id: changed,
          name: "two",
          flow: { level: "project", name: "report" },
          repoId: (await automations.getById(changed))?.repo.id ?? "",
          launchText: null,
          inputs: { client: "contoso" },
          agent: null,
          cron: "0 8 * * *",
        });
        await bed.automations.remove(removed);
        creating.resolve();
        await vi.waitFor(() => {
          expect(fetches.get("two")).toHaveLength(2);
        });
        fetched("two");

        await vi.waitFor(async () => {
          expect(await occurrences.findStarting()).toEqual([]);
        });
        const create = vi.mocked(bed.module.get(TaskService).create);
        expect(create.mock.calls.map(([{ inputs }]) => inputs?.client)).toEqual(
          ["acme", "contoso"],
        );
      });

      it("leaves to the next start of the app those that still wait when it stops", async () => {
        for (const name of ["a", "b", "c", "d", "e"]) {
          await dueOn(name);
        }
        await sleeps(2 * HOUR);
        await vi.waitFor(() => {
          expect(fetches.size).toBe(4);
        });
        fetched("a");
        await started("a");
        fetched("b");
        await settles();

        await bed.module.get(ScheduleFollowService).onModuleDestroy();
        fetched("c", false);
        for (const name of ["a", "b", "c", "d", "e"]) {
          fetched(name);
        }
        creating.resolve();

        await vi.waitFor(async () => {
          expect(await occurrences.findStarting()).toHaveLength(4);
        });
        await settles();
        expect(starting).toEqual(["a"]);
      });

      it("checks a paused one again while a silent remote is waited for", async () => {
        await dueOn("silent");
        const id = await dueOn("paused");
        await bed.module
          .get(AutomationTurnService)
          .change(id, (automation) =>
            automation.paused(
              { reason: "flow-missing", inputs: [], problem: null },
              bed.clock.now(),
            ),
          );
        creating.resolve();
        await sleeps(2 * HOUR);
        await fetching("silent", "paused");

        fetched("paused");
        await vi.waitFor(() => {
          expect(fetches.get("paused")).toHaveLength(2);
        });
        fetched("paused");
        await settles();
        bed.clock.advance(LETS_PASS_MS);

        await started("paused");
        expect(await automations.getById(id)).toMatchObject({ pause: null });
        fetched("silent");
        await launched(2);
      });
    });

    it("keeps the runs of one automation in order when its fetch is slow", async () => {
      await createAutomation(bed, { cron: EVERY_MINUTE });
      await bed.automations.recovered();
      const release = Promise.withResolvers<boolean>();
      const fresh = vi
        .spyOn(bed.module.get(RepoService), "freshStart")
        .mockReturnValueOnce(release.promise);
      await sleeps(MINUTE);
      await vi.waitFor(() => {
        expect(fresh.mock.calls).toHaveLength(1);
      });
      await sleeps(MINUTE);
      expect(await occurrences.findStarting()).toHaveLength(2);

      release.resolve(true);

      expect(await launched(2)).toMatchObject([
        { scheduledFor: at("2027-01-04T06:01Z"), state: "started" },
        { scheduledFor: at("2027-01-04T06:02Z"), state: "skipped" },
      ]);
    });

    it("follows the schedules even when the runs left starting cannot be read", async () => {
      await createAutomation(bed);
      vi.spyOn(occurrences, "findStarting").mockRejectedValueOnce(
        new Error("the database is busy"),
      );
      await bed.automations.recovered();

      await sleeps(2 * HOUR);

      expect(await launched(1)).toMatchObject([{ state: "started" }]);
    });

    it("tells the page that listens", async () => {
      const { id } = await createAutomation(bed);
      await bed.automations.recovered();
      const left = new AbortController();
      const changes = bed.automations.watch({ signal: left.signal });
      const next = changes.next();

      await sleeps(2 * HOUR);

      expect(await next).toMatchObject({ value: { automationId: id } });
      left.abort();
      await launched(1);
    });
  });

  describe("after the times passed", () => {
    it("catches up once after three days asleep, and tells the others in one row", async () => {
      await createAutomation(bed);
      await bed.automations.recovered();

      await sleeps(2 * DAY + 3 * HOUR);

      expect(await launched(2)).toMatchObject([
        {
          state: "missed",
          lateReason: "asleep",
          scheduledFor: at("2027-01-04T08:00Z"),
          missed: { count: 2, to: at("2027-01-05T08:00Z") },
        },
        {
          state: "started",
          trigger: "catch-up",
          lateReason: "asleep",
          scheduledFor: at("2027-01-06T08:00Z"),
          namedAt: at("2027-01-06T09:00Z"),
        },
      ]);
    });

    it("notifies the times it missed at once, and none when it only runs late", async () => {
      const { id } = await createAutomation(bed);
      await bed.automations.recovered();
      await sleeps(3 * HOUR);
      await launched(1);
      const missed = () =>
        bed.notifier.notified.filter(
          (one) => one.id === `automation-missed:${id}`,
        );
      expect(missed()).toEqual([]);

      await sleeps(3 * DAY);

      await vi.waitFor(() => {
        expect(missed()).toEqual([
          {
            id: `automation-missed:${id}`,
            kind: "step-failed",
            title: "Client report",
            subtitle: "Runs missed",
            body: "2 runs did not start: this device was asleep.",
            target: { kind: "automation", automationId: id },
            sound: true,
          },
        ]);
      });
    });

    it("says asleep when no wake signal came, from its timer alone", async () => {
      await createAutomation(bed);
      await bed.automations.recovered();

      bed.clock.advance(3 * HOUR);

      expect(await launched(1)).toMatchObject([
        { trigger: "catch-up", lateReason: "asleep" },
      ]);
    });

    it("says closed for what passed before the app started", async () => {
      await createAutomation(bed);
      bed.clock.advance(DAY + 3 * HOUR);

      await bed.automations.recovered();

      expect(await launched(2)).toMatchObject([
        { state: "missed", lateReason: "closed", missed: { count: 1 } },
        { trigger: "catch-up", lateReason: "closed" },
      ]);
    });

    it("is on time up to a minute late, and a catch-up after it", async () => {
      await createAutomation(bed);
      await bed.automations.recovered();
      await passes(2 * HOUR - MINUTE);

      await sleeps(2 * MINUTE);
      expect(await launched(1)).toMatchObject([
        { trigger: "schedule", lateReason: null },
      ]);

      await passes(DAY - 2 * MINUTE);
      await sleeps(2 * MINUTE + 1);
      expect((await launched(2))[1]).toMatchObject({ trigger: "catch-up" });
    });

    it("keeps one row for a night of every minute, and stops counting at a thousand", async () => {
      await createAutomation(bed, { cron: EVERY_MINUTE });
      await bed.automations.recovered();

      await sleeps(2 * DAY);

      expect(await launched(2)).toMatchObject([
        {
          state: "missed",
          scheduledFor: at("2027-01-04T06:01Z"),
          missed: { count: 1000, to: at("2027-01-06T05:59Z") },
        },
        { state: "started", scheduledFor: at("2027-01-06T06:00Z") },
      ]);
    });

    it("skips a run while the one before it works", async () => {
      await createAutomation(bed, { cron: EVERY_MINUTE });
      await bed.automations.recovered();
      await sleeps(MINUTE);
      await launched(1);

      await sleeps(MINUTE);

      expect((await launched(2))[1]).toMatchObject({
        state: "skipped",
        reason: "still-working",
      });
    });
  });

  describe("each time starts one run", () => {
    it("starts one run when the wake and the timer come together", async () => {
      await createAutomation(bed);
      await bed.automations.recovered();

      bed.clock.advance(2 * HOUR);
      await Promise.all([bed.automations.woke(), bed.automations.woke()]);

      await launched(1);
      expect(await bed.module.get(TaskService).liveIds()).toHaveLength(1);
    });

    it("writes one run when two looks read the same automation", async () => {
      await createAutomation(bed);
      bed.clock.advance(2 * HOUR);
      const [automation] = await automations.findFollowed();
      if (automation === undefined) {
        throw new Error("the automation is gone");
      }
      const dues = bed.module.get(ScheduleDueService);
      const take = () =>
        dues.take(automation, {
          at: bed.clock.now(),
          lateReasonOf: () => null,
        });

      await Promise.allSettled([take(), take()]);

      expect(await occurrences.findAll()).toHaveLength(1);
    });

    it("takes up a run the app wrote and never launched, with its task", async () => {
      await createAutomation(bed);
      await bed.automations.recovered();
      vi.spyOn(
        bed.module.get(OccurrenceLaunchService),
        "launch",
      ).mockResolvedValue(undefined);
      await sleeps(2 * HOUR);
      const [written] = await occurrences.findStarting();
      vi.restoreAllMocks();

      await bed.automations.recovered();
      await bed.automations.recovered();

      expect(await launched(1)).toMatchObject([
        { id: written?.id, taskId: written?.taskId, state: "started" },
      ]);
      expect(await bed.module.get(TaskService).liveIds()).toEqual([
        written?.taskId,
      ]);
    });

    it("looks again at what it could not write", async () => {
      await createAutomation(bed);
      await bed.automations.recovered();
      vi.spyOn(automations, "insertDue").mockRejectedValueOnce(
        new Error("the disk is full"),
      );
      bed.clock.advance(2 * HOUR);
      await vi.waitFor(() => {
        expect(bed.logger.entries).toContainEqual(
          expect.objectContaining({
            message: "the schedule of an automation was not followed",
          }),
        );
      });
      expect(await rows()).toEqual([]);

      bed.clock.advance(15 * MINUTE);

      expect(await launched(1)).toMatchObject([
        {
          trigger: "catch-up",
          lateReason: null,
          scheduledFor: at("2027-01-04T08:00Z"),
        },
      ]);
    });

    it("follows the others when one automation fails", async () => {
      await createAutomation(bed, { cron: "0 7 * * *" });
      const { id } = await createAutomation(bed);
      await bed.automations.recovered();
      const schedule = bed.module.get(ScheduleService);
      const within = schedule.within.bind(schedule);
      vi.spyOn(schedule, "within").mockImplementation((cron, asked) => {
        if (cron === "0 7 * * *") {
          throw new Error("broken");
        }
        return within(cron, asked);
      });

      await sleeps(2 * HOUR);

      expect(await launched(1)).toMatchObject([{ automationId: id }]);
      expect(bed.logger.entries).toContainEqual(
        expect.objectContaining({
          message: "the schedule of an automation was not followed",
        }),
      );
    });
  });

  describe("a clock that is set", () => {
    it("runs no hour twice when it goes back, and goes on after it", async () => {
      await createAutomation(bed);
      await bed.automations.recovered();
      await sleeps(2 * HOUR);
      await launched(1);

      bed.clock.set(at("2027-01-04T07:00Z"));
      await bed.automations.woke();
      await sleeps(2 * HOUR);
      expect(await rows()).toHaveLength(1);

      await passes(DAY);
      expect((await launched(2))[1]).toMatchObject({
        scheduledFor: at("2027-01-05T08:00Z"),
        trigger: "schedule",
      });
    });

    it("counts only the hours after the last one it told", async () => {
      await createAutomation(bed, { cron: "0 * * * *" });
      await bed.automations.recovered();
      await sleeps(3 * HOUR);
      await launched(2);

      bed.clock.set(at("2027-01-04T06:30Z"));
      await bed.automations.woke();
      await sleeps(5 * HOUR);

      expect((await launched(4)).slice(2)).toMatchObject([
        {
          state: "missed",
          scheduledFor: at("2027-01-04T10:00Z"),
          missed: { count: 1, to: at("2027-01-04T10:00Z") },
        },
        { scheduledFor: at("2027-01-04T11:00Z") },
      ]);
    });

    it("is not stuck for years after a clock that was years ahead", async () => {
      await createAutomation(bed);
      await bed.automations.recovered();
      bed.clock.set(at("2031-01-04T07:00Z"));
      await bed.automations.woke();
      await launched(2);

      bed.clock.set(at("2027-01-04T07:00Z"));
      await bed.automations.woke();
      await sleeps(HOUR);

      await vi.waitFor(async () => {
        expect(await rows()).toContainEqual(
          expect.objectContaining({
            scheduledFor: at("2027-01-04T08:00Z"),
          }),
        );
      });
    });
  });

  describe("the time zone of the computer", () => {
    it("follows a new one, tells the page, and catches up no hour of the day before it", async () => {
      const { id } = await createAutomation(bed, { cron: "0 5 * * *" });
      await bed.automations.recovered();
      await passes(6 * HOUR);
      const changes = bed.automations.watch({});
      const told = changes.next();

      bed.clock.moveTo("America/New_York");
      await passes(15 * MINUTE);
      expect(await told).toMatchObject({ value: { automationId: id } });
      expect(await rows()).toEqual([]);

      await passes(22 * HOUR);
      expect(await launched(1)).toMatchObject([
        { trigger: "schedule", scheduledFor: at("2027-01-05T10:00Z") },
      ]);
    });

    it.each([
      {
        hour: "does not exist",
        from: "2027-03-27T12:00Z",
        due: "2027-03-28T01:00Z",
      },
      {
        hour: "comes twice",
        from: "2027-10-30T12:00Z",
        due: "2027-10-31T00:30Z",
      },
    ])("runs once an hour that $hour", async ({ from, due }) => {
      bed.clock.moveTo("Europe/Paris");
      bed.clock.set(at(from));
      await createAutomation(bed, { cron: "30 2 * * *" });
      await bed.automations.recovered();

      await passes(DAY);

      expect(await launched(1)).toMatchObject([
        { trigger: "schedule", scheduledFor: at(due) },
      ]);
    });
  });

  describe("a paused automation", () => {
    it("is checked again at its hour, and runs once its flow is back", async () => {
      const id = await pausedAutomation();
      const recheck = vi.spyOn(
        bed.module.get(AutomationRecheckService),
        "recheckDue",
      );
      await sleeps(DAY);
      await vi.waitFor(() => {
        expect(recheck.mock.settledResults.map(({ type }) => type)).toEqual([
          "fulfilled",
        ]);
      });
      expect(await rows()).toHaveLength(1);
      expect(await bed.automations.get(id)).toMatchObject({
        pause: { reason: "flow-broken" },
      });

      bed.putFlow("report", REPORT);
      await sleeps(DAY);

      expect((await launched(2))[1]).toMatchObject({
        state: "started",
        trigger: "schedule",
        scheduledFor: at("2027-01-06T08:00Z"),
      });
      expect(await bed.automations.get(id)).toMatchObject({ pause: null });
    });

    it("keeps its hour to check when the app stops during the check", async () => {
      const id = await pausedAutomation();
      const before = await automations.getById(id);
      const release = Promise.withResolvers<boolean>();
      const fresh = vi
        .spyOn(bed.module.get(RepoService), "freshStart")
        .mockReturnValueOnce(release.promise);

      await sleeps(DAY);
      await vi.waitFor(() => {
        expect(fresh.mock.calls).toHaveLength(1);
      });
      expect((await automations.getById(id))?.checkedUntil).toEqual(
        before?.checkedUntil,
      );

      release.resolve(true);
      await vi.waitFor(async () => {
        expect((await automations.getById(id))?.checkedUntil).toEqual(
          bed.clock.now(),
        );
      });
      expect(await rows()).toHaveLength(1);
    });

    it("starts nothing of the past when the user changes it during the check", async () => {
      const id = await pausedAutomation();
      const release = Promise.withResolvers<boolean>();
      const fresh = vi
        .spyOn(bed.module.get(RepoService), "freshStart")
        .mockReturnValueOnce(release.promise);
      await sleeps(DAY);
      await vi.waitFor(() => {
        expect(fresh.mock.calls).toHaveLength(1);
      });

      bed.putFlow("report", REPORT);
      bed.clock.advance(1000);
      await bed.automations.update({
        id,
        name: "Client report",
        flow: { level: "project", name: "report" },
        repoId: bed.repoId,
        launchText: null,
        inputs: { client: "acme" },
        agent: null,
        cron: "0 12 * * *",
      });
      const due = vi.spyOn(
        bed.module.get(ScheduleDueService),
        "takeAfterPause",
      );
      release.resolve(true);

      await vi.waitFor(() => {
        expect(due.mock.settledResults).toMatchObject([
          { type: "fulfilled", value: null },
        ]);
      });
      expect(await rows()).toHaveLength(1);
    });

    it("comes back without the hours of its pause", async () => {
      const id = await pausedAutomation();
      bed.putFlow("report", REPORT);

      await sleeps(DAY + HOUR);

      await vi.waitFor(async () => {
        expect(await bed.automations.get(id)).toMatchObject({ pause: null });
      });
      expect(await rows()).toHaveLength(1);
    });
  });
});
