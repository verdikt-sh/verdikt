import { suite } from "../../kit/cases.js";
import { databaseStaysBehindPorts as rule } from "./database-stays-behind-ports.js";
import { inServer } from "./server-sandbox.js";

const library = (source) =>
  new RegExp(`^\`${source}\` is how the server stores its data today`);
const implementation = /is the inside of an adapter/;
const tables = /hands over the tables themselves/;

suite(rule, {
  accepts: [
    {
      title: "a repository queries with Kysely and shares the Postgres helpers",
      file: inServer("load/database/member-load-hour.repository.ts"),
      source:
        'import { sql } from "kysely";\nimport { sizeOfLeavingRows } from "~/libs/postgres/leaving-rows";',
    },
    {
      title: "an adapter opens its own connection",
      file: inServer(
        "sync/adapters/change-feed/postgres-change-feed.adapter.ts",
      ),
      source:
        'import { Client } from "pg";\nimport { SYNC_CHANNEL } from "~/sync/database/sync.tables";',
    },
    {
      title: "the adapter of a library that needs the driver takes it",
      file: inServer("auth/database/postgres-auth-database.adapter.ts"),
      source: "const db = this.database.forTables();",
    },
    {
      title: "a shared helper builds SQL",
      file: inServer("libs/postgres/leaving-rows.ts"),
      source: 'import { sql } from "kysely";',
    },
    {
      title: "a service asks a repository port",
      file: inServer("accounts/accounts.service.ts"),
      source:
        'import { ACCOUNT_REPOSITORY } from "~/accounts/database/account.repository.port";',
    },
    {
      title: "a module binds its repositories and claims its tables",
      file: inServer("accounts/accounts.module.ts"),
      source:
        'import { AccountRepository } from "~/accounts/database/account.repository";\nimport { MemberRepository } from "./database/member.repository";\nCoreDatabaseModule.provideTables(ACCOUNTS_DB);',
    },
    {
      title: "the app lists the migrations",
      file: inServer("app.module.ts"),
      source:
        'import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";',
    },
    {
      title: "a service asks the core whether the migrations ran",
      file: inServer("accounts/first-admin.service.ts"),
      source:
        'import { DatabaseService } from "@repo/core/modules/database/database.service";\nthis.database.isMigrated();',
    },
    {
      title: "a spec seeds the tables",
      file: inServer("insights/queries/read/read.query-handler.spec.ts"),
      source:
        'import { Kysely } from "kysely";\nimport { LoadSharingRepository } from "~/load/database/load-sharing.repository";\ndatabase.forTables();',
    },
    {
      title: "a file outside the server",
      file: "/work/verdikt/packages/core/src/modules/task/task.service.ts",
      source: 'import { sql } from "kysely";',
    },
  ],
  rejects: [
    {
      title: "a query handler reads a table itself",
      file: inServer("insights/queries/read/read.query-handler.ts"),
      source:
        'import type { Kysely } from "kysely";\nimport type { LoadDb } from "~/load/database/load.tables";',
      problems: [
        { says: library("kysely"), line: 1 },
        { says: implementation, line: 2 },
      ],
    },
    {
      title: "a port names a Kysely type and a row",
      file: inServer("load/database/load-figures.repository.port.ts"),
      source:
        'import type { Selectable } from "kysely";\nimport type { LoadSharingTable } from "@repo/db/postgres/tables/load-sharing.table";\nimport type { LoadDb } from "./load.tables";',
      problems: [
        { says: library("kysely"), line: 1 },
        {
          says: library("@repo/db/postgres/tables/load-sharing.table"),
          line: 2,
        },
        { says: implementation, line: 3 },
      ],
    },
    {
      title: "a value of the auth module is typed as a row",
      file: inServer("auth/session-grant.ts"),
      source:
        'import type { AuthSessionTable } from "@repo/db/postgres/tables/auth-session.table";',
      problems: [
        { says: library("@repo/db/postgres/tables/auth-session.table") },
      ],
    },
    {
      title: "a service takes a repository rather than its port",
      file: inServer("sync/sync.service.ts"),
      source:
        'import { SyncRepository } from "~/sync/database/sync.repository";\nexport { SyncPruneRepository } from "./database/sync-prune.repository";',
      problems: [{ says: implementation }, { says: implementation }],
    },
    {
      title: "a service takes a Postgres helper",
      file: inServer("storage/storage.service.ts"),
      source:
        'const rows = await import("../libs/postgres/leaving-rows");\nimport { namingMissingTable } from "~/libs/postgres/missing-table";',
      problems: [{ says: implementation }, { says: implementation }],
    },
    {
      title: "a module binds the repository of another module",
      file: inServer("insights/insights.module.ts"),
      source:
        'import { LoadFiguresRepository } from "~/load/database/load-figures.repository";',
      problems: [{ says: implementation }],
    },
    {
      title: "a repository queries the tables of another module",
      file: inServer("sync/database/sync.repository.ts"),
      source:
        'import { ACCOUNTS_DB } from "~/accounts/database/accounts.tables";',
      problems: [{ says: implementation }],
    },
    {
      title: "a module lists migrations of its own",
      file: inServer("load/load.module.ts"),
      source:
        'import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";',
      problems: [{ says: library("@repo/db/postgres/postgres.migrations") }],
    },
    {
      title: "a service opens the tables",
      file: inServer("startup/startup.service.ts"),
      source:
        "this.database.forTables();\nCoreDatabaseModule.provideTables(SYNC_DB);",
      problems: [
        { says: tables, line: 1 },
        { says: tables, line: 2 },
      ],
    },
  ],
});
