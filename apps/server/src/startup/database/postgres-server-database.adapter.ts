import { Injectable } from "@nestjs/common";
import { DatabaseService } from "@repo/core/modules/database/database.service";
import { sql } from "kysely";

import type { ServerDatabasePort } from "~/startup/database/server-database.port";

const SORTING_COLLATION = "C";

@Injectable()
export class PostgresServerDatabaseAdapter implements ServerDatabasePort {
  public constructor(private readonly database: DatabaseService) {}

  public async reach(): Promise<void> {
    await sql`select 1`.execute(this.database.forTables<unknown>());
  }

  public async warning(): Promise<string | null> {
    const { rows } = await sql<{
      collation: string;
    }>`select datcollate as collation from pg_database where datname = current_database()`.execute(
      this.database.forTables<unknown>(),
    );
    const collation = rows[0]?.collation ?? null;
    return collation === SORTING_COLLATION
      ? null
      : `The database sorts text with the ${String(collation)} collation, not C: create it with POSTGRES_INITDB_ARGS="--locale=C", as the compose file does, so that an upgrade of the system's locales never reorders an index (ADR-0032).`;
  }
}
