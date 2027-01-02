import type { AutomationDb } from "@repo/core/modules/automation/database/automation.tables";
import type { TriggerReadingAggregate } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.aggregate";
import type {
  Expression,
  ExpressionBuilder,
  InsertQueryBuilder,
  InsertResult,
  Kysely,
  SqlBool,
} from "kysely";

type AutomationTables =
  AutomationDb extends Kysely<infer Tables> ? Tables : never;

type ReadingInsert = InsertQueryBuilder<
  AutomationTables,
  "trigger_reading",
  InsertResult
>;

export function replacingTheReading(insert: ReadingInsert): ReadingInsert {
  return insert.onConflict((conflict) =>
    conflict.column("automation_id").doUpdateSet((update) => ({
      first_read_at: update.ref("excluded.first_read_at"),
      since: update.ref("excluded.since"),
      looked_at: update.ref("excluded.looked_at"),
      next_look_at: update.ref("excluded.next_look_at"),
      failure: update.ref("excluded.failure"),
      failing_since: update.ref("excluded.failing_since"),
      problem: update.ref("excluded.problem"),
      told_at: update.ref("excluded.told_at"),
      tries: update.ref("excluded.tries"),
      stop: update.ref("excluded.stop"),
      stopped_at: update.ref("excluded.stopped_at"),
      resumed_at: update.ref("excluded.resumed_at"),
      key_owner: update.ref("excluded.key_owner"),
    })),
  );
}

type OnAnAutomation = (
  where: ExpressionBuilder<AutomationTables, "automation">,
) => Expression<SqlBool>;

export function burstStillAsked(id: string, burstAt: Date): OnAnAutomation {
  return (row) =>
    row.exists(
      row
        .selectFrom("trigger_reading")
        .select("automation_id")
        .where("automation_id", "=", id)
        .where("stop", "=", "burst")
        .where("stopped_at", "=", burstAt),
    );
}

export function readingUnmoved({
  id,
  resumedAt,
}: TriggerReadingAggregate): OnAnAutomation {
  return (row) =>
    row.not(
      row.exists(
        row
          .selectFrom("trigger_reading")
          .select("automation_id")
          .where("automation_id", "=", id)
          .where((where) =>
            where.or([
              where("stop", "is not", null),
              where("resumed_at", "is distinct from", resumedAt),
            ]),
          ),
      ),
    );
}
