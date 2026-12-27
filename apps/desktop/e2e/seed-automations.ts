import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { SEED_DATABASE } from "./seed-tasks.js";

const DAY_MS = 24 * 60 * 60 * 1000;

const RUN_MS = 60_000;

export function seedRuns(
  userData: string,
  { automation, count }: { automation: string; count: number },
): void {
  const database = new DatabaseSync(join(userData, SEED_DATABASE));
  try {
    const id = database
      .prepare("select id from automation where name = ?")
      .get(automation)?.id;
    if (typeof id !== "string") {
      throw new TypeError(`no automation is called ${automation}`);
    }
    const insert = database.prepare(
      "insert into automation_occurrence (id, automation_id, automation_name, trigger, scheduled_for, named_at, state, task_id, approved, started_at, result, ended_at, created_at, updated_at) values (?, ?, ?, 'schedule', ?, ?, 'started', ?, 0, ?, 'success', ?, ?, ?)",
    );
    const now = Date.now();
    database.exec("begin");
    for (let back = 1; back <= count; back += 1) {
      const at = new Date(now - back * DAY_MS).toISOString();
      const ended = new Date(now - back * DAY_MS + RUN_MS).toISOString();
      insert.run(
        randomUUID(),
        id,
        automation,
        at,
        at,
        randomUUID(),
        at,
        ended,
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
