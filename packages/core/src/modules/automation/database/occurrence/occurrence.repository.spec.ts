import { Module } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { AUTOMATION_DB } from "@repo/core/modules/automation/database/automation.tables";
import { AutomationRepository } from "@repo/core/modules/automation/database/automation/automation.repository";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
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
import { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import { NOTHING_HELD } from "@repo/core/modules/automation/domain/occurrence/occurrence.types";
import { TriggerEventAggregate } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.aggregate";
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
  ],
})
class AutomationFixtureModule {}

const AT = new Date("2026-12-25T07:00:00.000Z");

function idOf(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

const REPORT = { id: idOf(900), name: "Client report" };

function occurrenceOf(
  index: number,
  {
    automation = REPORT,
    scheduledFor = null,
    namedAt = AT,
  }: {
    automation?: typeof REPORT;
    scheduledFor?: Date | null;
    namedAt?: Date;
  } = {},
): OccurrenceAggregate {
  return OccurrenceAggregate.reserve({
    id: idOf(index),
    taskId: idOf(100 + index),
    automation,
    trigger: scheduledFor === null ? "manual" : "schedule",
    scheduledFor,
    lateReason: null,
    namedAt,
    at: AT,
  });
}

function endedAs(
  occurrence: OccurrenceAggregate,
  result: "success" | "failed",
): OccurrenceAggregate {
  const at = occurrence.namedAt;
  occurrence.started(at);
  occurrence.settled({ result, endedAt: at, failedStep: null }, at);
  return occurrence;
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "OccurrenceRepository, on SQLite only: the automation tables exist in the host's database alone",
  () => {
    let module: TestingModule;
    let occurrences: OccurrenceRepositoryPort;
    let automations: AutomationRepositoryPort;
    let events: TriggerEventRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [AutomationFixtureModule],
      }));
      occurrences = module.get<symbol, OccurrenceRepositoryPort>(
        OCCURRENCE_REPOSITORY,
      );
      automations = module.get<symbol, AutomationRepositoryPort>(
        AUTOMATION_REPOSITORY,
      );
      events = module.get<symbol, TriggerEventRepositoryPort>(
        TRIGGER_EVENT_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("refuses a second run of one automation for the same scheduled time", async () => {
      await occurrences.save(occurrenceOf(1, { scheduledFor: AT }));

      await expect(
        occurrences.save(occurrenceOf(2, { scheduledFor: AT })),
      ).rejects.toThrow(/UNIQUE/u);
      await occurrences.save(
        occurrenceOf(3, {
          scheduledFor: AT,
          automation: { id: idOf(901), name: "Other" },
        }),
      );
      await occurrences.save([occurrenceOf(4), occurrenceOf(5)]);
      expect(
        await occurrences.findPage(REPORT.id, { after: null, limit: 10 }),
      ).toHaveLength(3);
    });

    it("writes the runs due and how far the schedule was read together, or neither", async () => {
      const later = new Date(AT.getTime() + 60_000);
      const missedOf = (index: number) =>
        OccurrenceAggregate.missed({
          id: idOf(index),
          taskId: idOf(100 + index),
          automation: REPORT,
          from: AT,
          missed: { count: 3, to: later },
          lateReason: "closed",
          at: later,
        });
      const automation = AutomationAggregate.create({
        id: REPORT.id,
        owner: { orgId: idOf(1), owner: idOf(2) },
        draft: {
          name: REPORT.name,
          flow: { level: "project", name: "report" },
          repo: { id: idOf(3), name: "platform", remote: null },
          launchText: null,
          agent: null,
          inputs: { values: {}, secrets: [] },
          starts: { kind: "schedule", cron: "0 8 * * *" },
        },
        at: AT,
      });
      await automations.save(automation);

      await expect(
        automations.insertDue(automation, {
          occurrences: [missedOf(1), occurrenceOf(2, { scheduledFor: AT })],
          checkedUntil: later,
        }),
      ).rejects.toThrow(/UNIQUE/u);
      expect(await occurrences.findAll()).toEqual([]);
      expect(await automations.getById(REPORT.id)).toEqual(automation);

      const missed = missedOf(1);
      expect(
        await automations.insertDue(automation, {
          occurrences: [missed],
          checkedUntil: later,
        }),
      ).toBe(true);
      expect(await occurrences.findAll()).toEqual([missed]);
      expect(await automations.findFollowed()).toMatchObject([
        { checkedUntil: later },
      ]);
    });

    it("writes no run for an automation turned off or changed since it was read", async () => {
      const later = new Date(AT.getTime() + 60_000);
      const read = AutomationAggregate.create({
        id: REPORT.id,
        owner: { orgId: idOf(1), owner: idOf(2) },
        draft: {
          name: REPORT.name,
          flow: { level: "project", name: "report" },
          repo: { id: idOf(3), name: "platform", remote: null },
          launchText: null,
          agent: null,
          inputs: { values: {}, secrets: [] },
          starts: { kind: "schedule", cron: "0 8 * * *" },
        },
        at: AT,
      });
      await automations.save(read);
      const changed = await automations.getById(REPORT.id);
      changed?.turn(false, later);
      await automations.save(changed ?? []);

      expect(
        await automations.insertDue(read, {
          occurrences: [occurrenceOf(1, { scheduledFor: AT })],
          checkedUntil: later,
        }),
      ).toBe(false);
      await automations.saveCheckedUntil([read], later);

      expect(await occurrences.findAll()).toEqual([]);
      expect(await automations.getById(REPORT.id)).toEqual(changed);
      expect(await automations.findFollowed()).toEqual([]);
    });

    it("reads back what held a run and how it ended", async () => {
      const held = occurrenceOf(1);
      held.held(
        {
          reason: "scripts",
          scripts: [{ script: "scripts/fetch.sh", reason: "changed" }],
          commands: [],
          secrets: ["TOKEN"],
          servers: [],
          problem: null,
        },
        AT,
      );
      const ended = occurrenceOf(2);
      ended.started(AT);
      ended.settled(
        {
          result: "failed",
          endedAt: AT,
          failedStep: { number: 2, name: "analyse" },
        },
        AT,
      );
      await occurrences.save([held, ended]);

      expect(await occurrences.getById(held.id)).toEqual(held);
      expect(await occurrences.getById(ended.id)).toEqual(ended);
      expect(await occurrences.findUnsettled()).toEqual([]);
    });

    it("pages from the newest, the last written first for runs of the same time, without a gap or a repeat", async () => {
      const later = new Date(AT.getTime() + 60_000);
      await occurrences.save([
        occurrenceOf(1),
        occurrenceOf(2),
        occurrenceOf(3),
        occurrenceOf(4, { namedAt: later }),
      ]);

      const first = await occurrences.findPage(REPORT.id, {
        after: null,
        limit: 2,
      });
      const last = first.at(-1);
      const second = await occurrences.findPage(REPORT.id, {
        after:
          last === undefined ? null : { namedAt: last.namedAt, id: last.id },
        limit: 2,
      });

      expect([...first, ...second].map(({ id }) => id)).toEqual(
        [4, 3, 2, 1].map(idOf),
      );
    });

    it("gives the last run of each automation that is still there", async () => {
      const automationOf = (index: number) =>
        AutomationAggregate.create({
          id: idOf(index),
          owner: { orgId: idOf(1), owner: idOf(2) },
          draft: {
            name: "Report",
            flow: { level: "project", name: "report" },
            repo: { id: idOf(3), name: "platform", remote: null },
            launchText: null,
            agent: null,
            inputs: { values: {}, secrets: [] },
            starts: { kind: "schedule", cron: "0 8 * * *" },
          },
          at: AT,
        });
      const kept = automationOf(900);
      const removed = automationOf(901);
      removed.remove(AT);
      await automations.save([kept, removed]);
      await occurrences.save([
        occurrenceOf(1),
        occurrenceOf(2, { namedAt: new Date(AT.getTime() + 60_000) }),
        occurrenceOf(3, { automation: { id: removed.id, name: "Removed" } }),
      ]);

      expect((await occurrences.findLastOfEach()).map(({ id }) => id)).toEqual([
        idOf(2),
      ]);
      expect(await automations.findAll()).toEqual([kept]);
      expect(await automations.getById(removed.id)).toEqual(removed);
    });

    describe("the runs an event starts", () => {
      const TICKETS = { id: idOf(901), name: "Fix tickets" };

      function runOf(
        index: number,
        given: { namedAt?: Date; onEvent?: boolean } = {},
      ): OccurrenceAggregate {
        const { namedAt = AT, onEvent = true } = given;
        return onEvent
          ? OccurrenceAggregate.queue({
              id: idOf(index),
              taskId: idOf(100 + index),
              automation: TICKETS,
              eventId: idOf(200 + index),
              at: namedAt,
            })
          : occurrenceOf(index, { automation: TICKETS, namedAt });
      }

      beforeEach(async () => {
        await automations.save(
          AutomationAggregate.create({
            id: TICKETS.id,
            owner: { orgId: idOf(800), owner: "me" },
            draft: {
              name: TICKETS.name,
              flow: { level: "project", name: "fix" },
              repo: { id: null, name: "platform", remote: null },
              launchText: null,
              agent: null,
              inputs: { values: {}, secrets: [] },
              starts: { kind: "schedule", cron: "0 8 * * *" },
            },
            at: AT,
          }),
        );
      });

      const later = new Date(AT.getTime() + 60_000);

      it("are no last run while they are queued", async () => {
        const ran = endedAs(runOf(1), "failed");
        await occurrences.save([ran, runOf(2, { namedAt: later })]);

        const last = await occurrences.findLastOfEach();
        expect(last.map(({ id }) => id)).toEqual([ran.id]);
        await expect(
          occurrences.findPage(TICKETS.id, { after: null, limit: 10 }),
        ).resolves.toEqual([ran]);
      });

      it("are never archived as an older failed run, and archive none", async () => {
        const failed = endedAs(runOf(1), "failed");
        const failedByHand = endedAs(runOf(2, { onEvent: false }), "failed");
        const done = endedAs(runOf(3, { namedAt: later }), "success");
        await occurrences.save([
          failed,
          failedByHand,
          done,
          runOf(4, { namedAt: later }),
        ]);

        const finished = await occurrences.findToArchive();
        expect(finished.map(({ id }) => id)).toEqual([done.id]);
      });

      async function happened(index: number, at: Date): Promise<void> {
        await events.save(
          TriggerEventAggregate.find({
            id: idOf(200 + index),
            automationId: TICKETS.id,
            key: `ticket-${String(index)}`,
            title: `Ticket ${String(index)}`,
            at,
            by: null,
            fields: {},
            state: "counted",
            foundAt: later,
          }),
        );
      }

      it("wait in the order their events happened, then in the order they were found", async () => {
        await happened(1, later);
        await happened(2, AT);
        await happened(3, AT);
        await occurrences.save([
          runOf(3),
          runOf(2),
          runOf(1),
          runOf(4, { onEvent: false }),
        ]);

        const order: string[] = [];
        for (
          let next = await occurrences.findNextQueued(TICKETS.id);
          next !== null;
          next = await occurrences.findNextQueued(TICKETS.id)
        ) {
          order.push(next.id);
          expect(next.takesTurn(later)).toBe(true);
          await occurrences.save(next);
        }

        expect(order).toEqual([idOf(2), idOf(3), idOf(1)]);
        expect(await occurrences.findNextQueued(REPORT.id)).toBeNull();
      });

      it("give the next event of each automation in one read", async () => {
        await happened(1, later);
        await happened(2, AT);
        await happened(3, AT);
        await occurrences.save([runOf(1), runOf(2), runOf(3)]);

        const next = await events.findNextQueuedOf([TICKETS.id, REPORT.id]);
        expect(next.map(({ key }) => key)).toEqual(["ticket-2"]);
      });

      it("are open while they start, are held or did not end", async () => {
        const [starting, started, done, held] = [
          runOf(1),
          runOf(2),
          endedAs(runOf(3), "success"),
          runOf(4, { onEvent: false }),
        ];
        starting.takesTurn(later);
        started.started(later);
        held.held({ ...NOTHING_HELD, reason: "error" }, later);
        await occurrences.save([
          starting,
          started,
          done,
          held,
          runOf(5),
          occurrenceOf(6),
        ]);

        const open = await occurrences.findOpenOf(TICKETS.id);
        expect(open.map(({ id }) => id).toSorted()).toEqual([
          idOf(1),
          idOf(2),
          idOf(4),
        ]);
      });
    });
  },
);
