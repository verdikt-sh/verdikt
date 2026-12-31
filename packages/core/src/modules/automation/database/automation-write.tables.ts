import type { AutomationDb } from "@repo/core/modules/automation/database/automation.tables";
import { FORGOTTEN_KEY_SEPARATOR } from "@repo/core/modules/automation/mappers/trigger-event.mapper";
import type {
  InsertQueryBuilder,
  InsertResult,
  Kysely,
  Selectable,
  UpdateQueryBuilder,
  UpdateResult,
} from "kysely";

type AutomationTables =
  AutomationDb extends Kysely<infer Tables> ? Tables : never;

type AutomationRow = Selectable<AutomationTables["automation"]>;

const ROWS_A_STATEMENT = 500;

export function inStatements<Row>(rows: readonly Row[]): Row[][] {
  return Array.from(
    { length: Math.ceil(rows.length / ROWS_A_STATEMENT) },
    (_, index) =>
      rows.slice(index * ROWS_A_STATEMENT, (index + 1) * ROWS_A_STATEMENT),
  );
}

export function queued(
  ids: readonly string[],
): (
  insert: InsertQueryBuilder<
    AutomationTables,
    "automation_outbox",
    InsertResult
  >,
) => InsertQueryBuilder<
  AutomationTables,
  "automation_outbox",
  Pick<Selectable<AutomationTables["automation_outbox"]>, "org_id">
> {
  return (insert) =>
    insert
      .columns(["org_id", "automation_id", "revision"])
      .expression((builder) =>
        builder
          .selectFrom("automation")
          .innerJoin(
            "automation_outbox_target",
            "automation_outbox_target.org_id",
            "automation.org_id",
          )
          .select([
            "automation.org_id",
            "automation.id",
            builder.lit(1).as("revision"),
          ])
          .where("automation.id", "in", ids),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "automation_id"]).doUpdateSet((update) => ({
          revision: update("automation_outbox.revision", "+", 1),
        })),
      )
      .returning("org_id");
}

export function written(
  rows: readonly AutomationRow[],
): (
  insert: InsertQueryBuilder<AutomationTables, "automation", InsertResult>,
) => InsertQueryBuilder<AutomationTables, "automation", InsertResult> {
  return (insert) =>
    insert.values(rows).onConflict((conflict) =>
      conflict.column("id").doUpdateSet((update) => ({
        org_id: update.ref("excluded.org_id"),
        owner: update.ref("excluded.owner"),
        name: update.ref("excluded.name"),
        flow_level: update.ref("excluded.flow_level"),
        flow_name: update.ref("excluded.flow_name"),
        repo_id: update.ref("excluded.repo_id"),
        repo_name: update.ref("excluded.repo_name"),
        repo_remote: update.ref("excluded.repo_remote"),
        launch_text: update.ref("excluded.launch_text"),
        inputs: update.ref("excluded.inputs"),
        agent: update.ref("excluded.agent"),
        cron: update.ref("excluded.cron"),
        trigger: update.ref("excluded.trigger"),
        enabled: update.ref("excluded.enabled"),
        device_id: update.ref("excluded.device_id"),
        take_overs: update.ref("excluded.take_overs"),
        checked_until: update.ref("excluded.checked_until"),
        paused_reason: update.ref("excluded.paused_reason"),
        paused_inputs: update.ref("excluded.paused_inputs"),
        paused_problem: update.ref("excluded.paused_problem"),
        updated_at: update.ref("excluded.updated_at"),
        deleted_at: update.ref("excluded.deleted_at"),
      })),
    );
}

type EventUpdate = UpdateQueryBuilder<
  AutomationTables,
  "trigger_event",
  "trigger_event",
  UpdateResult
>;

export function forgettingTheKeys(
  ids: readonly string[],
): (update: EventUpdate) => EventUpdate {
  return (update) =>
    update
      .set((event) => ({
        event_key: event(
          event("id", "||", FORGOTTEN_KEY_SEPARATOR),
          "||",
          event.ref("event_key"),
        ),
      }))
      .where("automation_id", "in", ids)
      .where((event) =>
        event(
          "event_key",
          "not like",
          event("id", "||", `${FORGOTTEN_KEY_SEPARATOR}%`),
        ),
      );
}
