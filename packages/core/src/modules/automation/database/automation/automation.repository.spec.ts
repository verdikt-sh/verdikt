import { Module } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { AUTOMATION_DB } from "@repo/core/modules/automation/database/automation.tables";
import { AutomationRepository } from "@repo/core/modules/automation/database/automation/automation.repository";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
  type InsertFoundInput,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import { OccurrenceRepository } from "@repo/core/modules/automation/database/occurrence/occurrence.repository";
import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import { TriggerEventRepository } from "@repo/core/modules/automation/database/trigger-event/trigger-event.repository";
import {
  TRIGGER_EVENT_REPOSITORY,
  type TriggerEventRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-event/trigger-event.repository.port";
import { TriggerReadingRepository } from "@repo/core/modules/automation/database/trigger-reading/trigger-reading.repository";
import {
  TRIGGER_READING_REPOSITORY,
  type TriggerReadingRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-reading/trigger-reading.repository.port";
import { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type {
  AutomationDraft,
  ToolStart,
} from "@repo/core/modules/automation/domain/automation/automation.types";
import { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import { TriggerEventAggregate } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.aggregate";
import type { TriggerEventState } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.types";
import { TriggerReadingAggregate } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.aggregate";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  imports: [CqrsModule.forRoot()],
  providers: [
    CoreDatabaseModule.provideTables(AUTOMATION_DB),
    { provide: AUTOMATION_REPOSITORY, useClass: AutomationRepository },
    { provide: OCCURRENCE_REPOSITORY, useClass: OccurrenceRepository },
    { provide: TRIGGER_EVENT_REPOSITORY, useClass: TriggerEventRepository },
    { provide: TRIGGER_READING_REPOSITORY, useClass: TriggerReadingRepository },
  ],
})
class AutomationFixtureModule {}

const DAY = 24 * 60 * 60_000;
const AT = new Date("2027-01-04T06:00:00.000Z");
const LATER = new Date("2027-01-04T06:01:00.000Z");

const TOOL: ToolStart = {
  kind: "tool",
  tool: { level: "personal", name: "ready-tickets" },
  values: { team: "platform" },
  whose: { kind: "mine" },
  fills: { inputs: {}, launchText: null },
  everyMinutes: 1,
};

const DRAFT: AutomationDraft = {
  name: "Fix tickets",
  flow: { level: "project", name: "fix" },
  repo: { id: null, name: "platform", remote: null },
  launchText: null,
  agent: null,
  inputs: { values: {}, secrets: [] },
  starts: TOOL,
};

function idOf(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

function eventOf(
  index: number,
  {
    state = "counted",
    foundAt = AT,
  }: { state?: TriggerEventState; foundAt?: Date } = {},
): TriggerEventAggregate {
  return TriggerEventAggregate.find({
    id: idOf(200 + index),
    automationId: idOf(900),
    key: `ticket-${String(index)}`,
    title: `Ticket ${String(index)}`,
    at: AT,
    by: { id: "u1", name: "Ana" },
    fields: { url: "https://example.test", priority: null },
    state,
    foundAt,
  });
}

function other(
  index: number,
  change: (one: AutomationAggregate) => void,
): AutomationAggregate {
  const one = AutomationAggregate.create({
    id: idOf(index),
    owner: { orgId: idOf(800), owner: "me" },
    draft: DRAFT,
    at: AT,
  });
  change(one);
  return one;
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "AutomationRepository, on SQLite only: the automation tables exist in the host's database alone",
  () => {
    let module: TestingModule;
    let automations: AutomationRepositoryPort;
    let occurrences: OccurrenceRepositoryPort;
    let events: TriggerEventRepositoryPort;
    let readings: TriggerReadingRepositoryPort;
    let automation: AutomationAggregate;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [AutomationFixtureModule],
      }));
      automations = module.get<symbol, AutomationRepositoryPort>(
        AUTOMATION_REPOSITORY,
      );
      occurrences = module.get<symbol, OccurrenceRepositoryPort>(
        OCCURRENCE_REPOSITORY,
      );
      events = module.get<symbol, TriggerEventRepositoryPort>(
        TRIGGER_EVENT_REPOSITORY,
      );
      readings = module.get<symbol, TriggerReadingRepositoryPort>(
        TRIGGER_READING_REPOSITORY,
      );
      automation = AutomationAggregate.create({
        id: idOf(900),
        owner: { orgId: idOf(800), owner: "me" },
        draft: DRAFT,
        at: AT,
      });
      await automations.save(automation);
    });

    afterEach(async () => {
      await module.close();
    });

    function goodReading(isBurst = false): TriggerReadingAggregate {
      const reading = TriggerReadingAggregate.begin(automation.id, AT);
      reading.read({ at: AT, everyMinutes: 1, keyOwner: "u1", isBurst });
      return reading;
    }

    function runOf(event: TriggerEventAggregate): OccurrenceAggregate {
      const index = Number(event.id.slice(-3));
      return OccurrenceAggregate.queue({
        id: idOf(300 + index),
        taskId: idOf(600 + index),
        automation,
        eventId: event.id,
        at: AT,
      });
    }

    function found(input: Partial<InsertFoundInput> = {}): InsertFoundInput {
      const event = eventOf(1);
      return {
        reading: goodReading(),
        events: [event],
        occurrences: [runOf(event)],
        forgetsSeenBefore: null,
        ...input,
      };
    }

    async function answer(
      chosen: readonly TriggerEventAggregate[],
      burstAt = AT,
    ): Promise<boolean> {
      const reading = goodReading(true);
      reading.resume(LATER);
      return automations.insertAnswered(automation, {
        reading,
        burstAt,
        occurrences: chosen.map(runOf),
      });
    }

    async function written(): Promise<number[]> {
      return [
        (await readings.findAll()).length,
        (await events.findAll()).length,
        (await occurrences.findAll()).length,
      ];
    }

    describe("what a look found", () => {
      it("is written with its events and their queued runs, and read back as it was", async () => {
        const event = eventOf(1);
        const reading = goodReading();
        const run = runOf(event);

        await expect(
          automations.insertFound(
            automation,
            found({ reading, events: [event], occurrences: [run] }),
          ),
        ).resolves.toBe(true);

        await expect(readings.getById(automation.id)).resolves.toEqual(reading);
        await expect(events.findAll()).resolves.toEqual([event]);
        await expect(occurrences.findAll()).resolves.toEqual([run]);
        expect(run).toMatchObject({
          state: "queued",
          trigger: "event",
          eventId: event.id,
          namedAt: AT,
        });
      });

      it("is thrown away once the automation was changed, turned off or deleted", async () => {
        const read = await automations.getById(automation.id);
        if (read === null) {
          throw new Error("the automation is not there");
        }
        for (const change of [
          () => {
            automation.change(DRAFT, LATER);
          },
          () => automation.turn(false, new Date(LATER.getTime() + 1)),
          () => {
            automation.remove(new Date(LATER.getTime() + 2));
          },
        ]) {
          change();
          await automations.save(automation);
          await expect(automations.insertFound(read, found())).resolves.toBe(
            false,
          );
          await expect(written()).resolves.toEqual([0, 0, 0]);
        }
      });

      it("is thrown away once the reading stopped or was resumed while it looked", async () => {
        await readings.save(goodReading());
        const late = found({ reading: goodReading() });

        await readings.saveStop(automation.id, {
          stop: "too-many-runs",
          at: LATER,
        });
        await expect(automations.insertFound(automation, late)).resolves.toBe(
          false,
        );

        const stopped = await readings.getById(automation.id);
        expect(stopped).toMatchObject({
          stop: "too-many-runs",
          stoppedAt: LATER,
          nextLookAt: null,
        });
        expect(stopped?.resume(LATER)).toBe(true);
        await readings.save(stopped ?? []);
        await expect(automations.insertFound(automation, late)).resolves.toBe(
          false,
        );
        await expect(written()).resolves.toEqual([1, 0, 0]);
      });

      it("leaves nothing behind when one part of it cannot be written", async () => {
        const event = eventOf(1);
        const run = runOf(event);

        await expect(
          automations.insertFound(
            automation,
            found({ events: [event], occurrences: [run, run] }),
          ),
        ).rejects.toThrow("UNIQUE");

        await expect(written()).resolves.toEqual([0, 0, 0]);
      });

      it("takes more events than one statement holds", async () => {
        const many = Array.from({ length: 1200 }, (_, index) =>
          eventOf(index, { state: "known" }),
        );
        await automations.insertFound(
          automation,
          found({ events: many, occurrences: [] }),
        );

        await expect(
          events.findKnown(
            automation.id,
            many.map(({ key }) => key),
          ),
        ).resolves.toHaveLength(1200);
      });

      it("forgets the events not seen for 30 days, but for one whose run waits", async () => {
        const waits = eventOf(1);
        const gone = eventOf(2, { state: "known" });
        const seen = eventOf(3, { state: "known" });
        await automations.insertFound(
          automation,
          found({ events: [waits, gone, seen], occurrences: [runOf(waits)] }),
        );
        const now = new Date(AT.getTime() + 31 * DAY);
        expect(seen.seenAgain(now)).toBe(true);

        await automations.insertFound(
          automation,
          found({
            events: [seen],
            occurrences: [],
            forgetsSeenBefore: new Date(now.getTime() - 30 * DAY),
          }),
        );

        const left = await events.findAll();
        expect(left.map(({ key }) => key).toSorted()).toEqual([
          "ticket-1",
          "ticket-3",
        ]);
        expect(left.find(({ key }) => key === seen.key)?.lastSeenAt).toEqual(
          now,
        );
      });
    });

    async function stateNow() {
      const [run] = await occurrences.findAll();
      const asked = await events.getById(idOf(202));
      return {
        run: run?.state,
        reason: run?.reason,
        asked: asked?.state,
        readings: (await readings.findAll()).length,
      };
    }

    describe("a change of the automation", () => {
      beforeEach(async () => {
        const [counted, asked] = [eventOf(1), eventOf(2, { state: "asked" })];
        await automations.insertFound(
          automation,
          found({
            reading: goodReading(true),
            events: [counted, asked],
            occurrences: [runOf(counted)],
          }),
        );
      });

      const ENDED = {
        run: "skipped",
        reason: "by-you",
        asked: "known",
        readings: 0,
      };

      it("sets the queue aside and forgets the reading once turned off", async () => {
        automation.turn(false, LATER);
        await automations.save(automation);

        await expect(stateNow()).resolves.toEqual(ENDED);
      });

      it("does so once another computer took it over", async () => {
        const { enabled, inputs, launchText } = automation;
        automation.received(
          {
            id: automation.id,
            orgId: automation.orgId,
            owner: automation.owner,
            name: automation.name,
            flow: automation.flow,
            repo: automation.repo,
            launchText,
            inputs,
            agent: null,
            starts: TOOL,
            enabled,
            deviceId: "laptop",
            takeOvers: 1,
            createdAt: AT,
            updatedAt: LATER,
            deletedAt: null,
          },
          { repoId: null, at: LATER },
        );
        await automations.saveReceived(automation);

        await expect(stateNow()).resolves.toEqual(ENDED);
      });

      it("keeps the queue and reads afresh once the values of the tool changed", async () => {
        automation.change(
          { ...DRAFT, starts: { ...TOOL, values: { team: "web" } } },
          LATER,
        );
        await automations.save(automation);

        await expect(stateNow()).resolves.toMatchObject({
          run: "queued",
          asked: "known",
          readings: 0,
        });
      });

      it("knows its old events no longer once the tool or its values changed, however often, and keeps what they say", async () => {
        const keys = ["ticket-1", "ticket-2"];
        const known = () => events.findKnown(automation.id, keys);
        const before = await events.findOf([idOf(201), idOf(202)]);
        for (const [index, team] of ["web", "mobile"].entries()) {
          automation.change(
            { ...DRAFT, starts: { ...TOOL, values: { team } } },
            new Date(LATER.getTime() + index),
          );
          await automations.save(automation);
          await expect(known()).resolves.toEqual([]);
        }
        const [first] = await events.findOf([idOf(201)]);
        expect(first).toMatchObject({
          key: "ticket-1",
          title: before[0]?.title,
          isForgotten: true,
        });

        const again = TriggerEventAggregate.find({
          id: idOf(251),
          automationId: automation.id,
          key: "ticket-1",
          title: "Ticket 1 of web",
          at: LATER,
          by: null,
          fields: {},
          state: "known",
          foundAt: LATER,
        });
        await events.save([again, ...(first === undefined ? [] : [first])]);
        await expect(known()).resolves.toEqual([again]);
      });

      it("still knows its events once turned off then on", async () => {
        automation.turn(false, LATER);
        await automations.save(automation);
        automation.turn(true, new Date(LATER.getTime() + 1));
        await automations.save(automation);

        await expect(
          events.findKnown(automation.id, ["ticket-1", "ticket-2"]),
        ).resolves.toHaveLength(2);
      });

      it("touches nothing when only its name changed", async () => {
        automation.change({ ...DRAFT, name: "Other" }, LATER);
        await automations.save(automation);

        await expect(stateNow()).resolves.toMatchObject({
          run: "queued",
          asked: "asked",
          readings: 1,
        });
      });

      it("lets go of the events it asked about once the reading is resumed", async () => {
        const reading = await readings.getById(automation.id);
        expect(reading?.stop).toBe("burst");
        expect(reading?.resume(LATER)).toBe(true);
        await readings.save(reading ?? []);

        await expect(stateNow()).resolves.toMatchObject({
          run: "queued",
          asked: "known",
          readings: 1,
        });
      });
    });

    describe("the answer to a burst", () => {
      const asked = [1, 2, 3].map((index) =>
        eventOf(index, { state: "asked" }),
      );
      const [first, second] = asked;

      beforeEach(async () => {
        await automations.insertFound(
          automation,
          found({ reading: goodReading(true), events: asked, occurrences: [] }),
        );
      });

      async function states(): Promise<string[]> {
        const known = await events.findKnown(
          automation.id,
          asked.map(({ key }) => key),
        );
        return known
          .toSorted((one, other_) => (one.key < other_.key ? -1 : 1))
          .map(({ state }) => state);
      }

      it("queues a run for each event chosen, leaves the others and resumes, all at once", async () => {
        await expect(answer(first === undefined ? [] : [first])).resolves.toBe(
          true,
        );

        await expect(states()).resolves.toEqual(["counted", "known", "known"]);
        await expect(occurrences.findAll()).resolves.toMatchObject([
          { state: "queued", eventId: first?.id },
        ]);
        await expect(readings.getById(automation.id)).resolves.toMatchObject({
          stop: null,
          resumedAt: LATER,
        });
      });

      it("is taken once, and never for another burst", async () => {
        await expect(answer(asked, LATER)).resolves.toBe(false);
        await expect(answer(asked)).resolves.toBe(true);
        await expect(answer(asked)).resolves.toBe(false);

        await expect(occurrences.findAll()).resolves.toHaveLength(3);
      });

      it("is refused once the automation was turned off or changed", async () => {
        const read = automation;
        const now = await automations.getById(automation.id);
        now?.turn(false, LATER);
        await automations.save(now ?? []);

        await expect(
          automations.insertAnswered(read, {
            reading: goodReading(),
            burstAt: AT,
            occurrences: asked.map(runOf),
          }),
        ).resolves.toBe(false);
        await expect(written()).resolves.toEqual([0, 3, 0]);
      });

      it("writes nothing when one part of it cannot be written", async () => {
        const run = runOf(second ?? eventOf(2));

        await expect(
          automations.insertAnswered(automation, {
            reading: goodReading(),
            burstAt: AT,
            occurrences: [run, run],
          }),
        ).rejects.toThrow("UNIQUE");

        await expect(states()).resolves.toEqual(["asked", "asked", "asked"]);
        await expect(readings.getById(automation.id)).resolves.toMatchObject({
          stop: "burst",
        });
      });

      it("takes more events than one statement holds", async () => {
        const many = Array.from({ length: 1500 }, (_, index) =>
          eventOf(1000 + index, { state: "asked" }),
        );
        await events.save(many.slice(0, 700));
        await events.save(many.slice(700));

        await expect(
          automations.insertAnswered(automation, {
            reading: goodReading(),
            burstAt: AT,
            occurrences: many.map((event, index) =>
              OccurrenceAggregate.queue({
                id: idOf(10_000 + index),
                taskId: idOf(20_000 + index),
                automation,
                eventId: event.id,
                at: AT,
              }),
            ),
          }),
        ).resolves.toBe(true);
        await expect(occurrences.findQueued()).resolves.toHaveLength(1500);
      });

      it("reads what is asked about newest first, the last found first at the same time, up to a limit", async () => {
        const newer = TriggerEventAggregate.find({
          id: idOf(250),
          automationId: automation.id,
          key: "newer",
          title: "Newer",
          at: LATER,
          by: null,
          fields: {},
          state: "asked",
          foundAt: LATER,
        });
        await events.save([newer, eventOf(9, { state: "known" })]);

        const every = await events.findAsked(automation.id, { limit: null });
        expect(every.map(({ key }) => key)).toEqual([
          "newer",
          "ticket-3",
          "ticket-2",
          "ticket-1",
        ]);
        await expect(
          events.findAsked(automation.id, { limit: 1 }),
        ).resolves.toEqual([newer]);
        await expect(events.findOf([newer.id, idOf(777)])).resolves.toEqual([
          newer,
        ]);
      });
    });

    it("finds only the automations on, here and started by a tool", async () => {
      await automations.save([
        other(901, (one) => one.turn(false, LATER)),
        other(902, (one) => {
          one.remove(LATER);
        }),
        other(903, (one) => {
          one.change(
            { ...DRAFT, starts: { kind: "schedule", cron: "0 8 * * *" } },
            LATER,
          );
        }),
      ]);

      const triggered = await automations.findTriggered();
      expect(triggered.map(({ id }) => id)).toEqual([automation.id]);
    });
  },
);
