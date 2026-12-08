import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

async function createFigures(
  db: Kysely<any>,
  table: "load_minute" | "load_hour",
  time: "minute" | "hour",
  count: "samples" | "minutes",
): Promise<void> {
  await db.schema
    .createTable(table)
    .addColumn(time, "text", (column) => column.notNull())
    .addColumn("subject", "text", (column) => column.notNull())
    .addColumn("subject_id", "text", (column) => column.notNull())
    .addColumn("part", "text", (column) => column.notNull())
    .addColumn(count, "integer", (column) => column.notNull())
    .addColumn("cpu_median", "real", (column) => column.notNull())
    .addColumn("cpu_peak", "real", (column) => column.notNull())
    .addColumn("memory_median", "integer", (column) => column.notNull())
    .addColumn("memory_peak", "integer", (column) => column.notNull())
    .addPrimaryKeyConstraint(`${table}_pkey`, [
      time,
      "subject",
      "subject_id",
      "part",
    ])
    .modifyEnd(sql`strict`)
    .execute();
}

export async function up(db: Kysely<any>): Promise<void> {
  await createFigures(db, "load_minute", "minute", "samples");
  await createFigures(db, "load_hour", "hour", "minutes");
  await db.schema
    .createTable("load_annotation")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("at", "text", (column) => column.notNull())
    .addColumn("task_id", "text")
    .addColumn("kind", "text", (column) => column.notNull())
    .addColumn("value", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("load_annotation_at_index")
    .on("load_annotation")
    .column("at")
    .execute();
  await db.schema
    .createIndex("load_annotation_task_index")
    .on("load_annotation")
    .columns(["task_id", "kind", "at"])
    .execute();
  await db.schema
    .createTable("load_upload")
    .addColumn("organisation_id", "text", (column) => column.notNull())
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("sent_through", "text", (column) => column.notNull())
    .addPrimaryKeyConstraint("load_upload_pkey", [
      "organisation_id",
      "member_id",
    ])
    .modifyEnd(sql`strict`)
    .execute();
}
