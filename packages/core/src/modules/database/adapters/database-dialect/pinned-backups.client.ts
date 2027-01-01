import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { sql, type Kysely } from "kysely";
import { z } from "zod";

const storedChoicesSchema = z.object({
  value: z.object({
    pinned: z.array(z.object({ kind: z.string(), id: z.string() })),
  }),
});

function pinnedIn(text: string): Set<string> {
  const stored = storedChoicesSchema.parse(JSON.parse(text));
  return new Set(
    stored.value.pinned.flatMap(({ kind, id }) =>
      kind === "backups" ? [id] : [],
    ),
  );
}

export async function pinnedBackups(
  db: Kysely<unknown>,
  logger: LoggerPort,
): Promise<ReadonlySet<string> | null> {
  try {
    const tables = await sql<{
      name: string;
    }>`select name from sqlite_master where type = 'table' and name = 'preference'`.execute(
      db,
    );
    if (tables.rows.length === 0) {
      return new Set();
    }
    const stored = await sql<{
      value: string;
    }>`select value from preference where name = 'deviceStorage'`.execute(db);
    const [row] = stored.rows;
    return row === undefined ? new Set() : pinnedIn(row.value);
  } catch (error) {
    logger.warn("the pinned backups could not be read, so none is removed", {
      err: error,
    });
    return null;
  }
}
