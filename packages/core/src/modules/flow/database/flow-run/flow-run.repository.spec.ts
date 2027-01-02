import { Module } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreFlowSecretModule } from "@repo/core/modules/flow-secret/flow-secret.module";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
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
import { FlowRunStaleException } from "@repo/core/modules/flow/domain/flow-run/flow-run.exceptions";
import type { RunParent } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import { FlowRunUnreadableException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { FlowRunMapper } from "@repo/core/modules/flow/mappers/flow-run.mapper";
import { FlowRunKeyService } from "@repo/core/modules/flow/services/flow-run-key/flow-run-key.service";
import { CoreShellEnvironmentModule } from "@repo/core/modules/shell-environment/shell-environment.module";
import {
  type CoreTestingModule,
  createCoreTestingModule,
} from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import {
  InMemorySecretStoreAdapter,
  SECRET_STORE_PORT,
} from "@repo/core/test-utils/fake-adapters";
import { queriesOn } from "@repo/core/test-utils/query-count";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { CompiledQuery } from "kysely";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

@Module({
  imports: [
    CqrsModule.forRoot(),
    CoreShellEnvironmentModule,
    CoreFlowSecretModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(FLOW_DB),
    StepIdDomainService,
    FlowReferenceDomainService,
    FlowRunKeyService,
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
    tools: [],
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
      labels: [],
      inputs: [],
      steps: [
        step("research", "research"),
        step("build", "implement"),
        step("review", "review"),
      ],
      launch: null,
      skills: null,
      brought: [],
      skillVersions: [],
      toolTrust: null,
    },
    at,
  });
}

const TYPED = "alpha-private-repo\nbeta-private-repo";

function secretRun(index: number): FlowRunAggregate {
  return FlowRunAggregate.start({
    id: idOf(index),
    taskId: "task-1",
    key: null,
    parent: null,
    sessionId: idOf(100 + index),
    ref: { level: "project", repoPath: "/code/platform", name: "audit" },
    source: { kind: "working-tree" },
    snapshot: {
      name: "audit",
      argument: TYPED,
      argumentSecret: true,
      labels: [],
      inputs: [
        { name: "repos", value: TYPED, type: "list", secret: true },
        { name: "note", value: "read only", type: "text", secret: false },
      ],
      steps: [
        { ...step("each", "review"), foreach: "${{ inputs.repos }}" },
        step("report", "report"),
      ],
      launch: null,
      skills: null,
      brought: [],
      skillVersions: [],
      toolTrust: null,
    },
    at: AT,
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

    it("gives back a saved flow run with its key, its source, its snapshot, its steps and its dates", async () => {
      const saved = run(1);
      await runs.save(saved);

      await expect(runs.getById(idOf(1))).resolves.toEqual(saved);
      expect((await runs.getById(idOf(1)))?.key).toBe("r1");
    });

    it("writes the run and its steps together, and finds the run by the session of any step", async () => {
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
    });

    it("gives back every attempt of a step, and finds the run by the session of an earlier one", async () => {
      const saved = run(1);
      saved.exited({
        sessionId: idOf(101),
        exit: { code: 1, signal: null },
        at: LATER,
      });
      saved.sessionEnded({ seq: 0, reason: "claude stopped", at: LATER });
      await runs.save(saved);
      saved.rerun({ seq: 0, sessionId: idOf(201), at: LATER });
      await runs.save(saved);

      await expect(runs.getById(idOf(1))).resolves.toEqual(saved);
      expect((await runs.bySessionId(idOf(101)))?.id).toBe(idOf(1));
      expect(saved.stepAt(0)?.earlier).toHaveLength(1);
    });

    it("gives each run its own steps and attempts, in order, when it reads several", async () => {
      const several = [1, 2, 3].map((index) => {
        const one = run(index);
        one.advance({
          fromSeq: 0,
          nextSessionId: idOf(200 + index),
          at: LATER,
        });
        if (index !== 2) {
          one.stepFailed({ seq: 1, reason: "claude stopped", at: LATER });
          one.rerun({ seq: 1, sessionId: idOf(300 + index), at: LATER });
        }
        return one;
      });
      await runs.save([...several, run(4, { at: LATER })]);

      expect(
        (await runs.ofTasks(["task-1"])).map(({ id, steps }) => ({
          id,
          steps: steps.map(({ seq, sessionId, earlier }) => ({
            seq,
            sessionId,
            earlier: earlier.map((attempt) => attempt.sessionId),
          })),
        })),
      ).toEqual([
        {
          id: idOf(1),
          steps: [
            { seq: 0, sessionId: idOf(101), earlier: [] },
            { seq: 1, sessionId: idOf(301), earlier: [idOf(201)] },
          ],
        },
        {
          id: idOf(2),
          steps: [
            { seq: 0, sessionId: idOf(102), earlier: [] },
            { seq: 1, sessionId: idOf(202), earlier: [] },
          ],
        },
        {
          id: idOf(3),
          steps: [
            { seq: 0, sessionId: idOf(103), earlier: [] },
            { seq: 1, sessionId: idOf(303), earlier: [idOf(203)] },
          ],
        },
        {
          id: idOf(4),
          steps: [{ seq: 0, sessionId: idOf(104), earlier: [] }],
        },
      ]);
    });

    it("reads whole only the oldest run of each task, sub-flow runs left out", async () => {
      await runs.save([run(2), run(3, { at: LATER }), run(4, { at: LATER })]);
      await runs.save(
        run(1, { at: new Date(0), parent: { runId: idOf(2), seq: 0 } }),
      );
      const readWhole = vi.spyOn(FlowSecretService.prototype, "runInputsOf");
      onTestFinished(() => readWhole.mockRestore());

      const oldest = await runs.oldestOf(["task-1", "no-such-task"]);

      expect(oldest.map(({ id }) => id)).toEqual([idOf(2)]);
      expect(readWhole.mock.calls).toEqual([[idOf(2)]]);
      await expect(runs.oldestOf([])).resolves.toEqual([]);
    });

    it("looks for the oldest runs by the index on their task, not through every root run by the one on the parent", async () => {
      await runs.save(run(1));
      const tasks = Array.from({ length: 50 }, (_, index) => `task-${index}`);

      const [search = ""] = await queriesOn("flow_run", () =>
        runs.oldestOf(tasks),
      );
      const plan = CompiledQuery.raw(`explain query plan ${search}`, tasks);

      const { rows } = await db.executeQuery<{ detail: string }>(plan);
      expect(rows[0]?.detail).toContain(
        "USING INDEX flow_run_task_key_unique (task_id=?)",
      );
    });

    it("finds the runs of many sessions, by an earlier attempt too, however long the list is", async () => {
      const tried = run(1);
      tried.exited({
        sessionId: idOf(101),
        exit: { code: 1, signal: null },
        at: LATER,
      });
      tried.sessionEnded({ seq: 0, reason: "claude stopped", at: LATER });
      await runs.save([tried, run(2), run(3)]);
      tried.rerun({ seq: 0, sessionId: idOf(201), at: LATER });
      await runs.save(tried);
      const unknown = Array.from(
        { length: 40_000 },
        (_, index) => `unknown-${String(index)}`,
      );

      const found = await runs.bySessionIds([
        idOf(101),
        idOf(201),
        idOf(102),
        ...unknown,
      ]);

      expect(found.map(({ id }) => id)).toEqual([idOf(1), idOf(2)]);
      await expect(runs.bySessionIds([])).resolves.toEqual([]);
    });

    it("keeps where a skipped step goes while the flow is paused", async () => {
      const saved = run(1);
      saved.interrupt(LATER);
      saved.pause(LATER);
      saved.skip({ seq: 0, nextSessionId: null, at: LATER });
      await runs.save(saved);

      const found = await runs.getById(idOf(1));

      expect(found?.stepAt(0)?.skippedTo).toBe("build");
      expect(found?.isPaused()).toBe(true);
    });

    it("keeps which step runs a restart started", async () => {
      const saved = run(1);
      saved.interrupt(LATER);
      saved.restart({ index: 0, args: null, nextSessionId: null, at: LATER });
      await runs.save(saved);

      const found = await runs.getById(idOf(1));

      expect(found?.steps.map((one) => one.played().replaces)).toEqual([
        false,
        true,
      ]);
    });

    it("refuses a copy of the run read before another one was saved, and keeps what that one wrote", async () => {
      await runs.save(run(1));
      const stale = await runs.getById(idOf(1));
      const stopped = await runs.getById(idOf(1));
      stopped?.cancel(LATER);
      await runs.save(stopped ?? []);
      stale?.advance({ fromSeq: 0, nextSessionId: idOf(201), at: LATER });

      await expect(runs.save(stale ?? [])).rejects.toThrow(
        FlowRunStaleException,
      );

      const kept = await runs.getById(idOf(1));
      expect(kept?.status).toBe("canceled");
      expect(kept?.steps).toHaveLength(1);
    });

    it("saves the same copy again and again, each save on top of its own last one", async () => {
      const saved = run(1);
      await runs.save(saved);
      saved.pause(LATER);
      await runs.save(saved);
      saved.cancel(LATER);

      await expect(runs.save(saved)).resolves.toBeUndefined();
    });

    it("gives the key after the highest of a task, whatever how many runs are left", async () => {
      const keys = module.get(FlowRunKeyService);
      await expect(keys.next("task-1")).resolves.toBe("r1");
      await runs.save([run(9), run(10)]);
      await runs.delete(run(9));

      await expect(keys.next("task-1")).resolves.toBe("r11");
      await expect(keys.next("task-2")).resolves.toBe("r1");
    });

    it("refuses two runs of one task under the same key", async () => {
      await runs.save(run(1));
      const twin = FlowRunAggregate.start({
        id: idOf(2),
        taskId: "task-1",
        key: "r1",
        parent: null,
        sessionId: null,
        ref: run(2).ref,
        source: null,
        snapshot: run(2).snapshot,
        at: AT,
      });

      await expect(runs.save(twin)).rejects.toThrow("UNIQUE constraint failed");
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
          labels: [],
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
          brought: [],
          skillVersions: [],
          toolTrust: null,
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

    it("writes when a variant reached its budget", async () => {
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
          labels: [],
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
          brought: [],
          skillVersions: [],
          toolTrust: null,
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
    });

    it("deletes a taken-back step", async () => {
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
    });

    it("lists every run, the oldest first, and deletes one with its steps", async () => {
      await runs.save([run(2, { at: LATER }), run(1)]);

      expect((await runs.findAll()).map((found) => found.id)).toEqual([
        idOf(1),
        idOf(2),
      ]);
      await expect(runs.delete(run(1))).resolves.toBe(true);
      await expect(runs.delete(run(1))).resolves.toBe(false);
      await expect(runs.getById(idOf(1))).resolves.toBeNull();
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
        (await runs.bySessionIds([idOf(101), idOf(102)])).map(({ id }) => id),
      ).toEqual([idOf(2)]);
      expect(
        logger.entries.find(({ level }) => level === "warn")?.fields,
      ).toMatchObject({ runId: idOf(1), column: "flow_run.flow_snapshot" });
    });

    it("reads every run page by page, and refuses a page holding a run it cannot read rather than leave it out", async () => {
      await runs.save([run(1), run(2), run(3)]);
      const idsAfter = async (id: string) =>
        (await runs.recordedAfter({ id, count: 2 })).map((found) => found.id);

      await expect(idsAfter("")).resolves.toEqual([idOf(1), idOf(2)]);
      await expect(idsAfter(idOf(2))).resolves.toEqual([idOf(3)]);
      await expect(idsAfter(idOf(3))).resolves.toEqual([]);
      await breakSnapshotOf(idOf(3));
      await expect(idsAfter(idOf(2))).rejects.toBeInstanceOf(
        FlowRunUnreadableException,
      );
    });

    it("still counts the key of a run it cannot read, so the next run takes a free one", async () => {
      await runs.save([run(1), run(2)]);
      await breakSnapshotOf(idOf(2));

      await expect(module.get(FlowRunKeyService).next("task-1")).resolves.toBe(
        "r3",
      );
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

    async function storedOf(runId: string): Promise<string> {
      const rows = await db
        .selectFrom("flow_run")
        .selectAll()
        .where("id", "=", runId)
        .execute();
      const steps = await db
        .selectFrom("flow_run_step")
        .selectAll()
        .where("run_id", "=", runId)
        .execute();
      return JSON.stringify({ rows, steps });
    }

    it("stores the secret inputs of a run and the items listed from them as ••••, and gives the run back whole", async () => {
      const saved = secretRun(7);
      await runs.save(saved);

      const stored = await storedOf(idOf(7));
      expect(stored).not.toContain("private-repo");
      expect(stored).toContain("••••");
      expect(stored).toContain("read only");
      const found = await runs.getById(idOf(7));
      expect(found?.snapshot).toEqual(saved.snapshot);
      expect(found?.steps.map(({ items, item }) => ({ items, item }))).toEqual(
        saved.steps.map(({ items, item }) => ({ items, item })),
      );
      expect(found?.steps[0]?.items).toEqual([
        "alpha-private-repo",
        "beta-private-repo",
      ]);
    });

    it("masks a secret input a step writes in its outputs before storing them", async () => {
      const saved = secretRun(8);
      await runs.save(saved);
      const child = saved.steps.at(-1);
      saved.recordOutput({
        seq: child?.seq ?? 1,
        output: { key: "summary", value: `checked ${TYPED}` },
        at: LATER,
      });
      await runs.save(saved);

      expect(await storedOf(idOf(8))).not.toContain("private-repo");
    });

    it("moves the secret values an older version stored in plain text out of the database", async () => {
      const old = secretRun(10);
      const { run: row, steps } = new FlowRunMapper(
        new StepIdDomainService(),
        new FlowReferenceDomainService(),
      ).toPersistence(old);
      await db.insertInto("flow_run").values(row).execute();
      await db
        .insertInto("flow_run_step")
        .values([...steps])
        .execute();

      await runs.hideStoredSecrets();

      expect(await storedOf(idOf(10))).not.toContain("private-repo");
      expect((await runs.getById(idOf(10)))?.snapshot).toEqual(old.snapshot);
    });

    it("leaves an older run's stored values where they are while the keychain cannot be read", async () => {
      const locked = new InMemorySecretStoreAdapter({
        encrypt: (value) => Promise.resolve(value),
        decrypt: () => Promise.resolve(null),
      });
      await locked.write("flow:run-inputs", {
        value: "{}",
        signal: new AbortController().signal,
      });
      const database = await startDatabaseUnderTest("sqlite");
      const { module: lockedModule } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [FlowRunFixtureModule],
        overrides: [{ provide: SECRET_STORE_PORT, useValue: locked }],
      });
      onTestFinished(() => lockedModule.close());
      const lockedRuns = lockedModule.get<symbol, FlowRunRepositoryPort>(
        FLOW_RUN_REPOSITORY,
      );
      const lockedDb = lockedModule.get<symbol, FlowDb>(FLOW_DB);
      const old = secretRun(11);
      const { run: row, steps } = new FlowRunMapper(
        new StepIdDomainService(),
        new FlowReferenceDomainService(),
      ).toPersistence(old);
      await lockedDb.insertInto("flow_run").values(row).execute();
      await lockedDb
        .insertInto("flow_run_step")
        .values([...steps])
        .execute();

      await lockedRuns.hideStoredSecrets();

      const stored = await lockedDb
        .selectFrom("flow_run")
        .select("flow_snapshot")
        .where("id", "=", idOf(11))
        .executeTakeFirst();
      expect(stored?.flow_snapshot).toContain("private-repo");
    });

    it("forgets the secret inputs of a run once the run is deleted", async () => {
      const saved = secretRun(9);
      await runs.save(saved);
      const secrets = module.get(FlowSecretService);
      await expect(secrets.runInputsOf(idOf(9))).resolves.not.toBeNull();

      await runs.delete(saved);

      await expect(secrets.runInputsOf(idOf(9))).resolves.toBeNull();
    });

    it("saves the snapshot of a run alone, and lets one read before be saved after", async () => {
      const read = run(4);
      await runs.save(read);
      const compared = await runs.getById(idOf(4));
      const toolTrust = {
        root: "/code/platform",
        confirms: {},
        checked: ["fetch a"],
        yeses: [],
        asks: ["upload"],
      };
      compared?.toolsCompared({ ...compared.snapshot, toolTrust });

      if (compared !== null) await runs.saveSnapshot(compared);
      await runs.save(read);

      expect((await runs.getById(idOf(4)))?.snapshot.toolTrust).toEqual(
        toolTrust,
      );
    });

    it("reads back the rows the mapper writes", async () => {
      const saved = run(3);
      await runs.save(saved);

      const found = await runs.getById(idOf(3));
      expect(
        found === null
          ? null
          : new FlowRunMapper(
              new StepIdDomainService(),
              new FlowReferenceDomainService(),
            ).toPersistence(found),
      ).toEqual(
        new FlowRunMapper(
          new StepIdDomainService(),
          new FlowReferenceDomainService(),
        ).toPersistence(saved),
      );
    });
  },
);
