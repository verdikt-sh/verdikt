import type { ReadApart } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { type CompiledQuery, type Kysely, sql } from "kysely";

export interface DatabaseSizes {
  fileBytes: number;
  tables: ReadonlyMap<string, number>;
}

export interface DatabaseReader {
  readApart<Row>(
    query: CompiledQuery<Row>,
    take: (row: Row) => void,
  ): Promise<void>;
  sizes(): Promise<DatabaseSizes>;
}

const PAGES = sql<{ bytes: number }>`
  select page_count * page_size as bytes
  from pragma_page_count(), pragma_page_size()`;

const PAGE_BYTES = sql<{ name: string; bytes: number }>`
  select name, pgsize as bytes from dbstat where aggregate = true`;

const OWNERS = sql<{ name: string; owner: string }>`
  select name, tbl_name as owner from sqlite_schema where type in ('table', 'index')`;

export class ApartReadsClient implements DatabaseReader {
  public constructor(
    private readonly db: Kysely<unknown>,
    private readonly apart: ReadApart | null,
  ) {}

  public async readApart<Row>(
    query: CompiledQuery<Row>,
    take: (row: Row) => void,
  ): Promise<void> {
    if (this.apart === null) {
      const { rows } = await this.db.executeQuery(query);
      rows.forEach(take);
    } else {
      await this.apart(query, take);
    }
  }

  public async sizes(): Promise<DatabaseSizes> {
    const [pages, owners] = await Promise.all([
      PAGES.execute(this.db),
      OWNERS.execute(this.db),
    ]);
    const ownerOf = new Map(
      owners.rows.map(({ name, owner }) => [name, owner]),
    );
    const tables = new Map<string, number>();
    await this.readApart(PAGE_BYTES.compile(this.db), ({ name, bytes }) => {
      const table = ownerOf.get(name) ?? name;
      tables.set(table, (tables.get(table) ?? 0) + bytes);
    });
    return { fileBytes: pages.rows[0]?.bytes ?? 0, tables };
  }
}
