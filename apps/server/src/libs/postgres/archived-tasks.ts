import { type RawBuilder, sql, type SqlBool, type Transaction } from "kysely";

export function ofArchivedTask(
  taskId: RawBuilder<unknown>,
  archivedBefore: Date | null,
): RawBuilder<SqlBool> {
  return archivedBefore === null
    ? sql<SqlBool>`false`
    : sql<SqlBool>`coalesce(${taskId} in (
        select task.id from task where ${isArchivedBefore(archivedBefore)}
      ), false)`;
}

function isArchivedBefore(date: Date): RawBuilder<SqlBool> {
  return sql<SqlBool>`(task.archived_at < ${date} and task.archive_seen_at < ${date})`;
}

export async function lockTasks<Tables>(
  trx: Transaction<Tables>,
  taskIds: RawBuilder<unknown>,
): Promise<void> {
  await sql`
    select id from task where id in (${taskIds})
    order by id for share`.execute(trx);
}

interface ArchivedTasks {
  archivedBefore: Date;
  among: RawBuilder<unknown>;
  limit: number;
}

export async function lockArchivedTasks<Tables>(
  trx: Transaction<Tables>,
  { archivedBefore, among, limit }: ArchivedTasks,
): Promise<string[]> {
  const { rows } = await sql<{ id: string }>`
    select id from task
    where ${isArchivedBefore(archivedBefore)} and id in (${among})
    order by id limit ${limit} for share`.execute(trx);
  return rows.map(({ id }) => id);
}
