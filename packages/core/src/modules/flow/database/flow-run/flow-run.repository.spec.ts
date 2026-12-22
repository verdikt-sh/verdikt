import { Module } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { FlowRunRepository } from "@repo/core/modules/flow/database/flow-run/flow-run.repository";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { RunParent } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import { FlowRunUnreadableException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { FlowRunMapper } from "@repo/core/modules/flow/mappers/flow-run.mapper";
import {
  type CoreTestingModule,
  createCoreTestingModule,
} from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  imports: [CqrsModule],
  providers: [
    CoreDatabaseModule.provideTables(FLOW_DB),
    StepIdDomainService,
    { provide: FLOW_RUN_REPOSITORY, useClass: FlowRunRepository },
  ],
})
class FlowRunFixtureModule {}

const AT = new Date("2026-12-03T10:00:00.123Z");
const LATER = new Date("2026-12-03T10:05:00.456Z");

function idOf(index: number): string {
  return `0190a3c2-7b1e-7c00-9000-${String(index).padStart(12, "0")}`;
}

function step(id: string, skill: string) {
  return {
    kind: "skill" as const,
    notify: null,
    mcp: [],
    agent: null,
    confirm: false,
    foreach: null,
    variantStep: null,
    id,
    skill,
    args: null,
    transition: "waits" as const,
    model: "opus",
    effort: "max" as const,
    session: "new" as const,
    outputs: null,
    route: null,
  };
}

function run(
  index: number,
  { at = AT, parent = null }: { at?: Date; parent?: RunParent | null } = {},
): FlowRunAggregate {
  return FlowRunAggregate.start({
    id: idOf(index),
    taskId: "task-1",
    key: `r${index}`,
    parent,
    sessionId: idOf(100 + index),
    ref: { level: "project", repoPath: "/code/a:b platform", name: "ship" },
    source: { kind: "base", ref: "origin/main", commit: "abc123" },
    snapshot: {
      name: "ship",
      argument: "add a button",
      argumentSecret: false,
      inputs: [],
      steps: [
        step("research", "research"),
        step("build", "implement"),
        step("review", "review"),
      ],
      launch: null,
      skills: null,
    },
    at,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "FlowRunRepository, on SQLite only: the flow run tables exist in the host's database alone",
  () => {
    let module: TestingModule;
    let runs: FlowRunRepositoryPort;
    let db: FlowDb;
    let logger: CoreTestingModule["logger"];

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module, logger } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [FlowRunFixtureModule],
      }));
      runs = module.get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
      db = module.get<symbol, FlowDb>(FLOW_DB);
    });

    afterEach(async () => {
      await module.close();
    });

    async function eventsOf(runId: string) {
      return db
        .selectFrom("flow_event")
        .select(["seq", "type"])
        .where("run_id", "=", runId)
        .orderBy("id")
        .execute();
    }

    it("gives back a saved flow run with its key, its source, its snapshot, its steps and its dates", async () => {
      await runs.save(run(1));

      await expect(runs.getById(idOf(1))).resolves.toEqual(run(1));
      expect((await runs.getById(idOf(1)))?.key).toBe("r1");
    });

    it("writes the run, its steps and its events together, and finds the run by the session of any step", async () => {
      const saved = run(1);
      await runs.save(saved);
      saved.advance({ fromSeq: 0, nextSessionId: idOf(201), at: LATER });
      await runs.save(saved);

      const found = await runs.bySessionId(idOf(201));
      expect(found?.id).toBe(idOf(1));
      expect(found?.steps.map((each) => [each.stepId, each.status])).toEqual([
        ["research", "success"],
        ["build", "running"],
      ]);
      await expect(runs.bySessionId(idOf(101))).resolves.toMatchObject({
        id: idOf(1),
      });
      await expect(runs.bySessionId("no-such-session")).resolves.toBeNull();
      await expect(eventsOf(idOf(1))).resolves.toEqual([
        { seq: 0, type: "step-start" },
        { seq: 0, type: "step-result" },
        { seq: 1, type: "step-start" },
      ]);
      expect(saved.pendingEvents).toEqual([]);
    });

    it("writes the outputs a script step recorded once the step is saved again", async () => {
      const saved = FlowRunAggregate.start({
        id: idOf(1),
        taskId: "task-1",
        parent: null,
        sessionId: null,
        ref: { level: "project", repoPath: "/code/platform", name: "ship" },
        source: { kind: "working-tree" },
        snapshot: {
          name: "ship",
          argument: "add a button",
          argumentSecret: false,
          inputs: [],
          steps: [
            {
              kind: "script",
              notify: null,
              confirm: false,
              foreach: null,
              variantStep: null,
              id: "check",
              script: {
                level: "project",
                root: "/code/platform",
                path: "scripts/check.sh",
                fingerprint: "f1",
                content: "exit 0\n",
              },
              timeoutMs: 600_000,
              transition: "goes-on",
              outputs: null,
              route: null,
              secrets: [],
            },
          ],
          launch: null,
          skills: null,
        },
        at: AT,
      });
      await runs.save(saved);
      saved.scriptEnded({
        seq: 0,
        status: "success",
        nextSessionId: null,
        outputs: { pr_url: "https://example.test/pr/1" },
        at: LATER,
      });
      await runs.save(saved);

      const found = await runs.getById(idOf(1));
      expect(found?.stepAt(0)?.outputs).toEqual({
        pr_url: "https://example.test/pr/1",
      });
    });

    it("writes when a variant reached its budget, with its budget-reached event", async () => {
      const saved = FlowRunAggregate.start({
        id: idOf(1),
        taskId: "task-1",
        sessionId: null,
        key: "r1",
        parent: null,
        ref: { level: "project", repoPath: "/code/platform", name: "try-ab" },
        source: { kind: "working-tree" },
        snapshot: {
          name: "try-ab",
          argument: "",
          argumentSecret: false,
          inputs: [],
          steps: [
            {
              ...step("try", "implement"),
              transition: "goes-on",
              foreach: "careful\nterse",
              variantStep: {
                keep: "artifacts",
                state: [],
                budget: { minutes: 30, tokens: 400_000 },
                workspace: "shared",
              },
            },
            {
              kind: "choose",
              id: "pick",
              variants: "try",
              question: null,
              judge: null,
              decides: false,
              transition: "goes-on",
              foreach: null,
              outputs: null,
              route: null,
              notify: null,
            },
          ],
          launch: null,
          skills: null,
        },
        at: AT,
      });
      saved.variantsReady({
        seq: 0,
        outcome: { kind: "start", commit: "c0" },
        nextSessionId: idOf(201),
        at: AT,
      });
      await runs.save(saved);
      saved.budgetReached({ seq: 1, nextSessionId: null, at: LATER });
      await runs.save(saved);

      const found = await runs.getById(idOf(1));
      expect(found?.stepAt(1)?.budgetReachedAt).toEqual(LATER);
      expect(found?.snapshot).toEqual(saved.snapshot);
      await expect(eventsOf(idOf(1))).resolves.toContainEqual({
        seq: 1,
        type: "budget-reached",
      });
    });

    it("deletes a taken-back step with its start and the result of the step before", async () => {
      const saved = run(1);
      saved.advance({ fromSeq: 0, nextSessionId: idOf(201), at: LATER });
      await runs.save(saved);

      saved.takeBack(1, LATER);
      await runs.save(saved);

      const found = await runs.getById(idOf(1));
      expect(found?.status).toBe("waiting");
      expect(found?.steps.map((each) => [each.seq, each.status])).toEqual([
        [0, "waiting"],
      ]);
      await expect(runs.bySessionId(idOf(201))).resolves.toBeNull();
      await expect(eventsOf(idOf(1))).resolves.toEqual([
        { seq: 0, type: "step-start" },
      ]);
    });

    it("lists every run, the oldest first, and deletes one with its steps and events", async () => {
      await runs.save([run(2, { at: LATER }), run(1)]);

      expect((await runs.findAll()).map((found) => found.id)).toEqual([
        idOf(1),
        idOf(2),
      ]);
      await expect(runs.delete(run(1))).resolves.toBe(true);
      await expect(runs.delete(run(1))).resolves.toBe(false);
      await expect(runs.getById(idOf(1))).resolves.toBeNull();
      await expect(eventsOf(idOf(1))).resolves.toEqual([]);
    });

    it("lists the runs of a task without the child runs its flow steps started", async () => {
      await runs.save([
        run(1),
        run(2, { at: LATER, parent: { runId: idOf(1), seq: 1 } }),
      ]);

      expect((await runs.ofTasks(["task-1"])).map((found) => found.id)).toEqual(
        [idOf(1)],
      );
      expect((await runs.getById(idOf(2)))?.parent()).toEqual({
        runId: idOf(1),
        seq: 1,
      });
    });

    it("finds every child run of some runs, the oldest first", async () => {
      await runs.save([
        run(1),
        run(2, { parent: { runId: idOf(1), seq: 1 } }),
        run(3, { at: LATER, parent: { runId: idOf(1), seq: 1 } }),
        run(5),
        run(4, { parent: { runId: idOf(5), seq: 0 } }),
      ]);

      expect(
        (await runs.childrenOf([idOf(1)])).map((found) => found.id),
      ).toEqual([idOf(2), idOf(3)]);
      await expect(runs.childrenOf([])).resolves.toEqual([]);
    });

    it("lists only the runs not over, the oldest first", async () => {
      const over = run(3);
      over.replyEnded({ seq: 0, marker: false, at: LATER });
      over.advance({ fromSeq: 0, nextSessionId: idOf(301), at: LATER });
      over.advance({ fromSeq: 1, nextSessionId: idOf(302), at: LATER });
      over.replyEnded({ seq: 2, marker: false, at: LATER });
      const waiting = run(2, { at: LATER });
      waiting.replyEnded({ seq: 0, marker: false, at: LATER });
      await runs.save([over, waiting, run(1)]);

      expect(over.status).toBe("success");
      expect((await runs.unfinished()).map((found) => found.id)).toEqual([
        idOf(1),
        idOf(2),
      ]);
    });

    it("finds the latest run of a flow by its level, its repository and its name, and none for another", async () => {
      const elsewhere = FlowRunAggregate.start({
        id: idOf(9),
        taskId: "task-9",
        parent: null,
        sessionId: idOf(109),
        ref: { level: "project", repoPath: "/code/other", name: "ship" },
        source: null,
        snapshot: run(9).snapshot,
        at: new Date("2026-12-04T10:00:00.000Z"),
      });
      await runs.save([run(1), run(2, { at: LATER }), elsewhere]);

      const ref = run(1).ref;
      await expect(runs.latestOf(ref)).resolves.toMatchObject({ id: idOf(2) });
      await expect(
        runs.latestOf({ ...ref, name: "review" }),
      ).resolves.toBeNull();
    });

    async function breakSnapshotOf(runId: string): Promise<void> {
      await db
        .updateTable("flow_run")
        .set({ flow_snapshot: "{not json" })
        .where("id", "=", runId)
        .execute();
    }

    it("leaves out a run it cannot read and logs it, so every other run of the task stays readable", async () => {
      await runs.save([run(1), run(2, { at: LATER })]);
      await breakSnapshotOf(idOf(1));

      expect((await runs.findAll()).map((found) => found.id)).toEqual([
        idOf(2),
      ]);
      expect((await runs.ofTasks(["task-1"])).map((found) => found.id)).toEqual(
        [idOf(2)],
      );
      expect((await runs.unfinished()).map((found) => found.id)).toEqual([
        idOf(2),
      ]);
      expect(
        logger.entries.find(({ level }) => level === "warn")?.fields,
      ).toMatchObject({ runId: idOf(1), column: "flow_run.flow_snapshot" });
    });

    it("refuses the run it cannot read, by its id or a session, with an error that names the run and its column", async () => {
      await runs.save(run(1));
      await breakSnapshotOf(idOf(1));

      const refusal = await runs
        .getById(idOf(1))
        .catch((error: unknown) => error);
      expect(refusal).toBeInstanceOf(FlowRunUnreadableException);
      expect((refusal as FlowRunUnreadableException).metadata).toEqual({
        runId: idOf(1),
        column: "flow_run.flow_snapshot",
      });
      await expect(runs.bySessionId(idOf(101))).rejects.toBeInstanceOf(
        FlowRunUnreadableException,
      );
    });

    it("reads back the rows the mapper writes", async () => {
      const saved = run(3);
      await runs.save(saved);

      const found = await runs.getById(idOf(3));
      expect(
        found === null
          ? null
          : new FlowRunMapper(new StepIdDomainService()).toPersistence(found),
      ).toEqual(
        new FlowRunMapper(new StepIdDomainService()).toPersistence(saved),
      );
    });
  },
);
