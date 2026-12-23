import type { StoredFlowRun } from "@repo/core/modules/flow/mappers/flow-run.mapper";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { startDatabaseUnderTest } from "@repo/core/test-utils/database-under-test";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import type { FlowRunStepTable } from "@repo/db/sqlite/tables/flow-run-step.table";
import type { FlowRunTable } from "@repo/db/sqlite/tables/flow-run.table";
import type { FlowStepAttemptTable } from "@repo/db/sqlite/tables/flow-step-attempt.table";
import { Kysely, sql } from "kysely";

interface CopiedTables {
  flow_run: FlowRunTable;
  flow_run_step: FlowRunStepTable;
  flow_step_attempt: FlowStepAttemptTable;
}

const CHAIN_AT = "2026-11-14T10:00:00.000Z";

const FIRST_RECORDS_MIGRATION = "0061";

function snapshotOf(skills: readonly string[]): string {
  return JSON.stringify({
    v: 2,
    value: {
      name: "ship",
      argument: "add a button",
      steps: skills.map((skill) => ({
        skill,
        args: null,
        transition: "waits",
        model: "opus",
        effort: "high",
      })),
    },
  });
}

async function chainOf(
  db: Kysely<CopiedTables>,
  skills: readonly string[],
): Promise<void> {
  const ref = JSON.stringify({
    v: 1,
    value: { level: "project", repoPath: "/code/platform", name: "ship" },
  });
  const sessions = skills.map((_, index) => `session-${String(index)}`);
  for (const [index, sessionId] of sessions.entries()) {
    const next = sessions[index + 1] ?? null;
    await sql`insert into flow_run (session_id, flow_ref, flow_snapshot, step_index,
                next_session_id, created_at, updated_at)
              values (${sessionId}, ${ref}, ${snapshotOf(skills)}, ${index}, ${next},
                ${CHAIN_AT}, ${CHAIN_AT})`.execute(db);
    await sql`insert into session (id, task_id, conversation_id, title, prompt, state,
                status, marked_unread, started, model, effort, permission_mode, fast_mode,
                last_active_at, created_at, updated_at)
              values (${sessionId}, 'task-1', ${`conversation-${sessionId}`}, ${sessionId},
                ${sessionId}, 'off', 'idle', 0, 1, 'opus', 'high', 'own', 0,
                ${CHAIN_AT}, ${CHAIN_AT}, ${CHAIN_AT})`.execute(db);
  }
}

export async function flowRunCopiedFromChain(
  skills: readonly string[],
): Promise<StoredFlowRun> {
  const database = await startDatabaseUnderTest("sqlite");
  const db = new Kysely<CopiedTables>({
    dialect: database.dialect().createDialect(new FakeLoggerAdapter()),
  });
  try {
    await new DatabaseMigrator(
      db,
      Object.fromEntries(
        Object.entries(sqliteMigrations).filter(
          ([name]) => name < FIRST_RECORDS_MIGRATION,
        ),
      ),
    ).migrateToLatest();
    await chainOf(db, skills);
    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
    return {
      run: await db
        .selectFrom("flow_run")
        .selectAll()
        .executeTakeFirstOrThrow(),
      steps: await db.selectFrom("flow_run_step").selectAll().execute(),
      attempts: await db.selectFrom("flow_step_attempt").selectAll().execute(),
    };
  } finally {
    await db.destroy();
    await database.stop();
  }
}
