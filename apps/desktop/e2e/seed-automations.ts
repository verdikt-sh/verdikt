import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { SEED_DATABASE, seedTasks } from "./seed-tasks.js";

const DAY_MS = 24 * 60 * 60 * 1000;

const RUN_MS = 60_000;

export function seedRuns(
  userData: string,
  {
    automation,
    count,
    archived = false,
    failedEvery = Infinity,
  }: {
    automation: string;
    count: number;
    archived?: boolean;
    failedEvery?: number;
  },
): void {
  const now = Date.now();
  const taskIds = Array.from({ length: count }, () => randomUUID());
  if (archived) {
    seedTasks(
      userData,
      taskIds.map((id, index) => ({
        id,
        title: `${automation} · ${String(index + 1)}`,
        archivedAt: new Date(now - (index + 1) * DAY_MS + RUN_MS),
        archivedDocuments: 1,
      })),
    );
  }
  const database = new DatabaseSync(join(userData, SEED_DATABASE));
  try {
    const id = database
      .prepare("select id from automation where name = ?")
      .get(automation)?.id;
    if (typeof id !== "string") {
      throw new TypeError(`no automation is called ${automation}`);
    }
    const insert = database.prepare(
      "insert into automation_occurrence (id, automation_id, automation_name, trigger, scheduled_for, named_at, state, task_id, approved, started_at, result, failed_step, failed_step_name, ended_at, archived_at, created_at, updated_at) values (?, ?, ?, 'schedule', ?, ?, 'started', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    database.exec("begin");
    for (const [index, taskId] of taskIds.entries()) {
      const back = index + 1;
      const failed = back % failedEvery === 0;
      const at = new Date(now - back * DAY_MS).toISOString();
      const ended = new Date(now - back * DAY_MS + RUN_MS).toISOString();
      insert.run(
        randomUUID(),
        id,
        automation,
        at,
        at,
        taskId,
        at,
        failed ? "failed" : "success",
        failed ? 1 : null,
        failed ? "collect" : null,
        ended,
        archived ? ended : null,
        at,
        ended,
      );
    }
    database.exec("commit");
  } finally {
    database.close();
  }
}

export function putBackSchedule(
  userData: string,
  { automation, days }: { automation: string; days: number },
): void {
  const database = new DatabaseSync(join(userData, SEED_DATABASE));
  try {
    const { changes } = database
      .prepare("update automation set checked_until = ? where name = ?")
      .run(new Date(Date.now() - days * DAY_MS).toISOString(), automation);
    if (changes !== 1) {
      throw new Error(`no automation is called ${automation}`);
    }
  } finally {
    database.close();
  }
}
