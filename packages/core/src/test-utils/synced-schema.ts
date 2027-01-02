import type {
  ColumnKind,
  ColumnShape,
  ColumnsByTable,
} from "@repo/db/table-columns/table-columns";
import { type Kysely, sql } from "kysely";

export interface DescribedColumn {
  type: string;
  nullable: boolean;
  default: string | null;
}

export type DescribedTables = Map<string, Map<string, DescribedColumn>>;

type PortableType =
  | "text"
  | "integer"
  | "bigint"
  | "double"
  | "boolean"
  | "timestamp"
  | "json";

const PORTABLE_BY_POSTGRES_TYPE: Readonly<Record<string, PortableType>> = {
  text: "text",
  integer: "integer",
  bigint: "bigint",
  "double precision": "double",
  boolean: "boolean",
  "timestamp with time zone": "timestamp",
  jsonb: "json",
};

const SQLITE_STORAGE: Readonly<Record<PortableType, string>> = {
  text: "text",
  integer: "integer",
  bigint: "integer",
  double: "real",
  boolean: "integer",
  timestamp: "text",
  json: "text",
};

const KIND_OF: Readonly<Record<PortableType, ColumnKind>> = {
  text: "text",
  integer: "number",
  bigint: "number",
  double: "number",
  boolean: "boolean",
  timestamp: "timestamp",
  json: "json",
};

const SERVER_ONLY_COLUMNS: Readonly<
  Record<string, { type: string; nullable: boolean }>
> = {
  sync_seq: { type: "bigint", nullable: false },
  pruned_through: { type: "timestamp with time zone", nullable: true },
  archive_seen_at: { type: "timestamp with time zone", nullable: true },
};

const BOOKKEEPING_TABLE = /^kysely_/;
const NOW_DEFAULT = /^(now\(\)|current_timestamp|strftime\(.*'now'\))$/i;
const POSTGRES_CAST = /::[a-z ]+(\[\])?$/i;

export async function describeSqlite(
  db: Kysely<unknown>,
): Promise<DescribedTables> {
  const tables = await sql<{
    name: string;
  }>`select name from sqlite_schema where type = 'table' and name not like 'sqlite_%' order by name`.execute(
    db,
  );
  const described: DescribedTables = new Map();
  for (const { name } of tables.rows) {
    const columns = await sql<{
      name: string;
      type: string;
      notnull: number;
      dflt_value: string | null;
    }>`select name, type, "notnull", dflt_value from pragma_table_info(${name})`.execute(
      db,
    );
    described.set(
      name,
      new Map(
        columns.rows.map((column) => [
          column.name,
          {
            type: column.type.toLowerCase(),
            nullable: column.notnull === 0,
            default: column.dflt_value,
          },
        ]),
      ),
    );
  }
  return described;
}

export async function describePostgres(
  db: Kysely<unknown>,
): Promise<DescribedTables> {
  const columns = await sql<{
    table_name: string;
    column_name: string;
    data_type: string;
    is_nullable: string;
    column_default: string | null;
  }>`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position`.execute(
    db,
  );
  const described: DescribedTables = new Map();
  for (const column of columns.rows) {
    const table =
      described.get(column.table_name) ?? new Map<string, DescribedColumn>();
    table.set(column.column_name, {
      type: column.data_type,
      nullable: column.is_nullable === "YES",
      default: column.column_default,
    });
    described.set(column.table_name, table);
  }
  return described;
}

export function compareSyncedTables(options: {
  sqlite: DescribedTables;
  postgres: DescribedTables;
  synced: ColumnsByTable;
}): string[] {
  const { sqlite, postgres, synced } = options;
  const problems: string[] = [];
  for (const table of postgres.keys()) {
    if (
      sqlite.has(table) &&
      !BOOKKEEPING_TABLE.test(table) &&
      synced[table] === undefined
    ) {
      problems.push(
        `${table} exists on both databases but is not in SyncedDatabase: add its type and columns to packages/db/src/synced/, or keep it on one database`,
      );
    }
  }
  for (const [table, shapes] of Object.entries(synced)) {
    problems.push(
      ...compareTable({
        table,
        shapes,
        sqlite: sqlite.get(table),
        postgres: postgres.get(table),
      }),
    );
  }
  return problems;
}

function compareTable(options: {
  table: string;
  shapes: Readonly<Record<string, ColumnShape>>;
  sqlite: Map<string, DescribedColumn> | undefined;
  postgres: Map<string, DescribedColumn> | undefined;
}): string[] {
  const { table, shapes, sqlite, postgres } = options;
  if (sqlite === undefined || postgres === undefined) {
    const missing = sqlite === undefined ? "SQLite" : "Postgres";
    return [`${table} is synced but the ${missing} migrations never create it`];
  }
  const names = new Set([
    ...Object.keys(shapes),
    ...sqlite.keys(),
    ...postgres.keys(),
  ]);
  return [...names].toSorted().flatMap((name) =>
    compareColumn({
      name,
      where: `${table}.${name}`,
      shape: shapes[name],
      sqlite: sqlite.get(name),
      postgres: postgres.get(name),
    }),
  );
}

function compareColumn(options: {
  name: string;
  where: string;
  shape: ColumnShape | undefined;
  sqlite: DescribedColumn | undefined;
  postgres: DescribedColumn | undefined;
}): string[] {
  const { name, where, shape, sqlite, postgres } = options;
  const serverOnly = SERVER_ONLY_COLUMNS[name];
  if (serverOnly !== undefined) {
    return compareServerOnlyColumn({ ...options, read: serverOnly });
  }
  const absent = [
    shape === undefined ? "the TypeScript interface" : null,
    sqlite === undefined ? "SQLite" : null,
    postgres === undefined ? "Postgres" : null,
  ].filter((side) => side !== null);
  if (shape === undefined || sqlite === undefined || postgres === undefined) {
    return [`${where} is missing from ${absent.join(" and ")}`];
  }
  const problems: string[] = [];
  const portable = PORTABLE_BY_POSTGRES_TYPE[postgres.type];
  if (portable === undefined) {
    problems.push(
      `${where} is ${postgres.type} on Postgres, a type ADR-0003 does not allow on a synced table`,
    );
  } else {
    if (SQLITE_STORAGE[portable] !== sqlite.type) {
      problems.push(
        `${where} is ${postgres.type} on Postgres, so SQLite must store it as ${SQLITE_STORAGE[portable]}, not ${sqlite.type}`,
      );
    }
    if (KIND_OF[portable] !== shape.kind) {
      problems.push(
        `${where} is ${postgres.type} on Postgres, which reads as ${KIND_OF[portable]} in TypeScript, but its interface says ${shape.kind}`,
      );
    }
  }
  if (sqlite.nullable !== postgres.nullable) {
    problems.push(
      `${where} is ${nullability(sqlite.nullable)} on SQLite but ${nullability(postgres.nullable)} on Postgres`,
    );
  }
  if (shape.nullable !== postgres.nullable) {
    problems.push(
      `${where} is ${nullability(postgres.nullable)} in the databases but ${nullability(shape.nullable)} in its interface`,
    );
  }
  const kind = portable === undefined ? shape.kind : KIND_OF[portable];
  const sqliteDefault = normalizeDefault(sqlite.default, kind);
  const postgresDefault = normalizeDefault(postgres.default, kind);
  if (sqliteDefault !== postgresDefault) {
    problems.push(
      `${where} defaults to ${String(sqliteDefault)} on SQLite but ${String(postgresDefault)} on Postgres`,
    );
  }
  const optional = postgresDefault !== null || postgres.nullable;
  if (shape.optional !== optional) {
    problems.push(
      `${where} is ${optional ? "optional" : "required"} on insert in the databases but ${shape.optional ? "optional" : "required"} in its interface`,
    );
  }
  return problems;
}

function compareServerOnlyColumn(options: {
  where: string;
  read: { type: string; nullable: boolean };
  shape: ColumnShape | undefined;
  sqlite: DescribedColumn | undefined;
  postgres: DescribedColumn | undefined;
}): string[] {
  const { where, read, shape, sqlite, postgres } = options;
  const present = [
    shape === undefined ? null : "the TypeScript interface",
    sqlite === undefined ? null : "SQLite",
  ].filter((side) => side !== null);
  const problems: string[] = [];
  if (present.length > 0) {
    problems.push(
      `${where} belongs to the server alone, so it must be missing from ${present.join(" and ")}`,
    );
  }
  if (
    postgres !== undefined &&
    (postgres.type !== read.type || postgres.nullable !== read.nullable)
  ) {
    problems.push(
      `${where} is ${postgres.type} ${nullability(postgres.nullable)} on Postgres, but the server reads it as ${read.type} ${nullability(read.nullable)}`,
    );
  }
  return problems;
}

function nullability(nullable: boolean): string {
  return nullable ? "nullable" : "not null";
}

function normalizeDefault(
  value: string | null,
  kind: ColumnKind,
): string | null {
  if (value === null) {
    return null;
  }
  let text = value.trim();
  while (text.startsWith("(") && text.endsWith(")")) {
    text = text.slice(1, -1).trim();
  }
  text = text.replace(POSTGRES_CAST, "");
  if (NOW_DEFAULT.test(text)) {
    return "now";
  }
  if (kind === "boolean") {
    if (text === "0") {
      return "false";
    }
    if (text === "1") {
      return "true";
    }
  }
  return text;
}

interface SqliteTableColumn {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}

export async function checkSqliteTables(
  db: Kysely<unknown>,
): Promise<string[]> {
  const tables = await sql<{
    name: string;
    strict: number;
  }>`select name, strict from pragma_table_list where schema = 'main' and type = 'table' and name not like 'sqlite_%' order by name`.execute(
    db,
  );
  const problems: string[] = [];
  for (const table of tables.rows) {
    if (BOOKKEEPING_TABLE.test(table.name)) {
      continue;
    }
    if (table.strict !== 1) {
      problems.push(
        `${table.name} is not STRICT: SQLite would store a value of any type in its columns; end its createTable with .modifyEnd(sql\`strict\`) (ADR-0040)`,
      );
    }
    problems.push(
      ...(await nullablePrimaryKeys(db, table.name)),
      ...(await unindexedSqliteForeignKeys(db, table.name)),
    );
  }
  return problems;
}

async function nullablePrimaryKeys(
  db: Kysely<unknown>,
  table: string,
): Promise<string[]> {
  const { rows } =
    await sql<SqliteTableColumn>`select name, type, "notnull", pk from pragma_table_info(${table})`.execute(
      db,
    );
  const keys = rows.filter((column) => column.pk > 0);
  const rowid = keys.length === 1 && keys[0]?.type.toLowerCase() === "integer";
  return keys
    .filter((column) => column.notnull === 0 && !rowid)
    .map(
      (column) =>
        `${table}.${column.name} is part of the primary key but nullable: SQLite lets a non-integer primary key hold null, so add notNull()`,
    );
}

async function unindexedSqliteForeignKeys(
  db: Kysely<unknown>,
  table: string,
): Promise<string[]> {
  const keys = await sql<{
    id: number;
    seq: number;
    from: string;
  }>`select id, seq, "from" from pragma_foreign_key_list(${table}) order by id, seq`.execute(
    db,
  );
  const indexes = await sql<{
    index_name: string;
    column_name: string | null;
  }>`select l.name as index_name, i.name as column_name from pragma_index_list(${table}) as l join pragma_index_info(l.name) as i order by l.name, i.seqno`.execute(
    db,
  );
  const leading = new Map<string, string[]>();
  for (const row of indexes.rows) {
    const columns = leading.get(row.index_name) ?? [];
    columns.push(row.column_name ?? "");
    leading.set(row.index_name, columns);
  }
  const byKey = new Map<number, string[]>();
  for (const key of keys.rows) {
    const columns = byKey.get(key.id) ?? [];
    columns.push(key.from);
    byKey.set(key.id, columns);
  }
  return [...byKey.values()]
    .filter(
      (columns) =>
        ![...leading.values()].some((indexed) =>
          columns.every((column, at) => indexed[at] === column),
        ),
    )
    .map(
      (columns) =>
        `${table}(${columns.join(", ")}) is a foreign key without an index: a delete or an update of the row it points at scans the whole table; create an index that starts with these columns`,
    );
}

export async function checkPostgresTables(
  db: Kysely<unknown>,
): Promise<string[]> {
  const unvalidated = await sql<{
    table_name: string;
    constraint_name: string;
  }>`select conrelid::regclass::text as table_name, conname as constraint_name from pg_constraint where connamespace = 'public'::regnamespace and not convalidated order by 1, 2`.execute(
    db,
  );
  const unindexed = await sql<{
    table_name: string;
    constraint_name: string;
  }>`select c.conrelid::regclass::text as table_name, c.conname as constraint_name from pg_constraint c where c.contype = 'f' and c.connamespace = 'public'::regnamespace and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and (string_to_array(i.indkey::text, ' ')::int2[])[1:array_length(c.conkey, 1)] = c.conkey) order by 1, 2`.execute(
    db,
  );
  return [
    ...unvalidated.rows.map(
      (row) =>
        `${row.table_name}.${row.constraint_name} is still NOT VALID: a migration added it without the later one that validates it (ADR-0004)`,
    ),
    ...unindexed.rows.map(
      (row) =>
        `${row.table_name}.${row.constraint_name} is a foreign key without an index: a delete or an update of the row it points at scans the whole table; create an index that starts with its columns`,
    ),
  ];
}
