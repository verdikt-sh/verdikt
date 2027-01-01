import {
  type DynamicModule,
  type FactoryProvider,
  Global,
  type InjectionToken,
  Module,
  type ModuleMetadata,
} from "@nestjs/common";
import { DatabaseDiskFullException } from "@repo/core/libs/exceptions/exception";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import type { DatabaseReader } from "@repo/core/modules/database/adapters/database-dialect/apart-reads.client";
import {
  DATABASE_DIALECT,
  type DatabaseDialectPort,
} from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { DatabaseService } from "@repo/core/modules/database/database.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  DatabaseMigrator,
  type Migrations,
} from "@repo/db/migrator/database-migrator";
import {
  POSTGRES_COLUMNS,
  type PostgresDatabase,
} from "@repo/db/postgres/postgres.database";
import {
  SQLITE_COLUMNS,
  type SqliteDatabase,
} from "@repo/db/sqlite/sqlite.database";
import {
  ColumnConversionPlugin,
  type ColumnsByTable,
  type DatabaseKind,
} from "@repo/db/table-columns/table-columns";
import { Kysely } from "kysely";

export type { DatabaseReader };

export const DATABASE_READER = Symbol("DATABASE_READER");

type KnownTables = SqliteDatabase & PostgresDatabase;

export type DeviceTable = keyof SqliteDatabase;

export type ModuleTables<Name extends keyof KnownTables> = {
  [Table in Name]: KnownTables[Table];
};

const COLUMNS_BY_KIND = {
  sqlite: SQLITE_COLUMNS,
  postgres: POSTGRES_COLUMNS,
} as const satisfies Record<DatabaseKind, ColumnsByTable>;

export interface CoreDatabaseModuleOptions {
  imports?: ModuleMetadata["imports"];
  inject?: InjectionToken[];
  useFactory: (
    ...args: never[]
  ) => DatabaseDialectPort | Promise<DatabaseDialectPort>;
  migrations?: Migrations;
  columns?: ColumnsByTable;
  onMigrating?: () => void;
  migrate?: MigrationMoment;
}

export type MigrationMoment = "on-connect" | "on-demand";

export interface CoreDatabaseVariantOptions {
  migrations?: Migrations;
  columns?: ColumnsByTable;
  onMigrating?: () => void;
  migrate?: MigrationMoment;
}

export interface DatabaseRoom {
  giveBack(): Promise<void>;
}

export interface DurableWrites {
  run<Tables, Result>(
    work: (db: Kysely<Tables>) => Promise<Result>,
  ): Promise<Result>;
}

interface MigrateOptions {
  db: Kysely<unknown>;
  dialect: DatabaseDialectPort;
  migrations: Migrations;
  logger: LoggingService;
  onMigrating: (() => void) | null;
}

function diskFullIn(error: unknown): DatabaseDiskFullException | null {
  for (
    let current: unknown = error;
    current instanceof Error;
    current = current.cause
  ) {
    if (current instanceof DatabaseDiskFullException) {
      return current;
    }
  }
  return null;
}

async function openSqliteDialect(
  config: CoreConfigService,
): Promise<DatabaseDialectPort> {
  if (config.getAdapterMode() === "fake") {
    const { InMemoryDatabaseDialectAdapter } =
      await import("@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter");
    return new InMemoryDatabaseDialectAdapter();
  }
  const { SqliteDatabaseDialectAdapter } =
    await import("@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter");
  return new SqliteDatabaseDialectAdapter({
    filename: config.getSqlitePath(),
  });
}

async function openPostgresDialect(
  config: CoreConfigService,
): Promise<DatabaseDialectPort> {
  const { PostgresDatabaseDialectAdapter } =
    await import("@repo/core/modules/database/adapters/database-dialect/postgres-database-dialect.adapter");
  return new PostgresDatabaseDialectAdapter({
    connectionString: config.getDatabaseUrl(),
  });
}

@Global()
@Module({})
export class CoreDatabaseModule {
  public static isDiskFull(error: unknown): boolean {
    return diskFullIn(error) !== null;
  }

  public static forSqlite(
    options: CoreDatabaseVariantOptions = {},
  ): DynamicModule {
    return CoreDatabaseModule.forRoot({
      ...options,
      useFactory: openSqliteDialect,
      inject: [CoreConfigService],
    });
  }

  public static forPostgres(
    options: CoreDatabaseVariantOptions = {},
  ): DynamicModule {
    return CoreDatabaseModule.forRoot({
      ...options,
      useFactory: openPostgresDialect,
      inject: [CoreConfigService],
    });
  }

  public static forRoot(options: CoreDatabaseModuleOptions): DynamicModule {
    const migrations = options.migrations ?? null;
    const onMigrating = options.onMigrating ?? null;
    const columns = options.columns ?? null;
    const moment = options.migrate ?? "on-connect";
    return {
      module: CoreDatabaseModule,
      imports: options.imports ?? [],
      providers: [
        {
          provide: DATABASE_DIALECT,
          useFactory: options.useFactory,
          inject: options.inject ?? [],
        },
        {
          provide: DatabaseService,
          useFactory: (dialect: DatabaseDialectPort, logger: LoggingService) =>
            CoreDatabaseModule.connect({
              dialect,
              migrations,
              columns,
              logger,
              onMigrating,
              moment,
            }),
          inject: [DATABASE_DIALECT, LoggingService],
        },
      ],
      exports: [DatabaseService],
    };
  }

  public static provideTables(token: symbol): FactoryProvider {
    return {
      provide: token,
      useFactory: (database: DatabaseService) => database.forTables(),
      inject: [DatabaseService],
    };
  }

  public static provideReader(): FactoryProvider<DatabaseReader> {
    return {
      provide: DATABASE_READER,
      useFactory: (database: DatabaseService) => database.reader(),
      inject: [DatabaseService],
    };
  }

  public static provideRoom(token: symbol): FactoryProvider {
    return {
      provide: token,
      useFactory: (database: DatabaseService): DatabaseRoom => ({
        giveBack: () => database.giveRoomBack(),
      }),
      inject: [DatabaseService],
    };
  }

  public static provideDurableWrites(token: symbol): FactoryProvider {
    return {
      provide: token,
      useFactory: (database: DatabaseService): DurableWrites => ({
        run: (work) => database.durably(work),
      }),
      inject: [DatabaseService],
    };
  }

  private static async connect(options: {
    dialect: DatabaseDialectPort;
    migrations: Migrations | null;
    columns: ColumnsByTable | null;
    logger: LoggingService;
    onMigrating: (() => void) | null;
    moment: MigrationMoment;
  }): Promise<DatabaseService> {
    const { dialect, migrations, columns, logger, onMigrating, moment } =
      options;
    const db = new Kysely<unknown>({
      dialect: dialect.createDialect(logger),
    });
    const plugin = new ColumnConversionPlugin(dialect.kind, {
      ...COLUMNS_BY_KIND[dialect.kind],
      ...columns,
    });
    const service = new DatabaseService({
      db: db.withPlugin(plugin),
      kind: dialect.kind,
      logger,
      readApart: dialect.readApart,
      giveRoomBack: () => dialect.giveRoomBack(),
      durably: (work) => dialect.durably(work),
      migrate:
        migrations === null
          ? null
          : () =>
              CoreDatabaseModule.migrate({
                db,
                dialect,
                migrations,
                logger,
                onMigrating,
              }),
      pending:
        migrations === null
          ? null
          : () => new DatabaseMigrator(db, migrations).pending(),
    });
    if (moment === "on-connect") {
      try {
        await service.migrate();
      } catch (error) {
        await db.destroy();
        throw error;
      }
    }
    return service;
  }

  private static async migrate(options: MigrateOptions): Promise<string[]> {
    try {
      return await CoreDatabaseModule.migrateOrThrow(options);
    } catch (error) {
      throw diskFullIn(error) ?? error;
    }
  }

  private static async migrateOrThrow(
    options: MigrateOptions,
  ): Promise<string[]> {
    const { db, dialect, migrations, logger, onMigrating } = options;
    const migrator = new DatabaseMigrator(db, migrations);
    const { executed, pending } = await migrator.state();
    if (pending.length > 0) {
      await dialect.assertRoomToMigrate();
      onMigrating?.();
    }
    const lastMigration = executed.at(-1);
    if (lastMigration !== undefined && pending.length > 0) {
      const backup = await dialect.backUpBeforeMigrating({
        db,
        lastMigration,
        logger,
      });
      if (backup !== null) {
        logger.info("database backed up", { kind: dialect.kind, backup });
      }
    }
    const applied = await migrator.migrateToLatest();
    logger.info("database migrated", { kind: dialect.kind, applied });
    return applied;
  }
}
