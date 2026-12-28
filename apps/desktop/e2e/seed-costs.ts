import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { localIdentityOf, SEED_DATABASE } from "./seed-tasks.js";

const NANOS_PER_USD = 1_000_000_000;
const SLOT_MS = 15 * 60 * 1000;
const COUNTED_DAYS = 29;

export const DAY_MS = 24 * 60 * 60 * 1000;

export type SeedCostInput = {
  taskId: string;
  sessionId: string;
  usd: number;
  at?: Date;
  step?: { flow: string; name: string; seq: number; attempt: number };
  skill?: string;
  agent?: "claude" | "codex";
  model?: string;
};

type SeedCostGapInput = {
  taskId: string;
  sessionId: string;
  from: Date;
  to: Date;
};

export type SeedCostsInput = {
  spent: readonly SeedCostInput[];
  gaps?: readonly SeedCostGapInput[];
};

function slotOf(at: Date): string {
  return new Date(Math.floor(at.getTime() / SLOT_MS) * SLOT_MS).toISOString();
}

function runIdsOf(costs: readonly SeedCostInput[]): Map<string, string> {
  return new Map(
    costs
      .filter(({ step }) => step !== undefined)
      .map(({ taskId, step }) => [
        `${taskId} ${step?.flow ?? ""}`,
        randomUUID(),
      ]),
  );
}

export function seedCosts(
  userData: string,
  { spent, gaps = [] }: SeedCostsInput,
): void {
  const database = new DatabaseSync(join(userData, SEED_DATABASE));
  try {
    const now = new Date();
    const { orgId, owner } = localIdentityOf(database, now.toISOString());
    const insertPlace = database.prepare(
      "insert into cost_place (key, org_id, member_id, task_id, session_id, run_id, step_seq, attempt, flow, flow_personal, step, skill, skill_personal, agent, model) values (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0, ?, ?)",
    );
    const insertEntry = database.prepare(
      "insert into cost_entry (id, place_id, session_id, slot_at, at, input_tokens, cache_read_tokens, cache_write_short_tokens, cache_write_long_tokens, output_tokens, web_searches, prompt_tokens, speed, usd_nanos) values (?, ?, ?, ?, ?, 1000, 0, 0, 0, 0, 0, 1000, 'standard', ?)",
    );
    const insertSlot = database.prepare(
      "insert into cost_slot (place_id, slot_at, input_tokens, cache_read_tokens, cache_write_short_tokens, cache_write_long_tokens, output_tokens, web_searches, replies, usd_nanos, unpriced_replies) values (?, ?, 1000, 0, 0, 0, 0, 0, 1, ?, 0)",
    );
    const insertGap = database.prepare(
      "insert into cost_gap (id, org_id, member_id, task_id, session_id, conversation_id, agent, reason, missing, from_at, to_at) values (?, ?, ?, ?, ?, ?, 'claude', 'file-gone', 'all', ?, ?)",
    );
    const runIds = runIdsOf(spent);
    database.exec("begin");
    database
      .prepare(
        "insert or replace into cost_space (org_id, counted_since) values (?, ?)",
      )
      .run(
        orgId,
        new Date(now.getTime() - COUNTED_DAYS * DAY_MS).toISOString(),
      );
    for (const cost of spent) {
      const { taskId, sessionId, step, usd } = cost;
      const at = cost.at ?? now;
      const nanos = Math.round(usd * NANOS_PER_USD);
      const { lastInsertRowid: placeId } = insertPlace.run(
        randomUUID(),
        orgId,
        owner,
        taskId,
        sessionId,
        runIds.get(`${taskId} ${step?.flow ?? ""}`) ?? null,
        step?.seq ?? null,
        step?.attempt ?? null,
        step?.flow ?? null,
        step?.name ?? null,
        cost.skill ?? null,
        cost.agent ?? "claude",
        cost.model ?? "claude-opus-5-6",
      );
      insertEntry.run(
        randomUUID(),
        placeId,
        sessionId,
        slotOf(at),
        at.toISOString(),
        nanos,
      );
      insertSlot.run(placeId, slotOf(at), nanos);
    }
    for (const { taskId, sessionId, from, to } of gaps) {
      insertGap.run(
        randomUUID(),
        orgId,
        owner,
        taskId,
        sessionId,
        randomUUID(),
        from.toISOString(),
        to.toISOString(),
      );
    }
    database.exec("commit");
  } finally {
    database.close();
  }
}
