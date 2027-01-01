import type { INestApplicationContext } from "@nestjs/common";
import {
  DATABASE_DIALECT,
  type DatabaseBackupRequest,
  type DatabaseDialectPort,
  type ReadApart,
} from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { DatabaseKind } from "@repo/db/table-columns/table-columns";
import {
  type DatabaseConnection,
  type Dialect,
  type Driver,
  Kysely,
  type TransactionSettings,
} from "kysely";

class BorrowedDriver implements Driver {
  public constructor(private readonly lender: Driver) {}

  public init(): Promise<void> {
    return Promise.resolve();
  }

  public acquireConnection(): Promise<DatabaseConnection> {
    return this.lender.acquireConnection();
  }

  public beginTransaction(
    connection: DatabaseConnection,
    settings: TransactionSettings,
  ): Promise<void> {
    return this.lender.beginTransaction(connection, settings);
  }

  public commitTransaction(connection: DatabaseConnection): Promise<void> {
    return this.lender.commitTransaction(connection);
  }

  public rollbackTransaction(connection: DatabaseConnection): Promise<void> {
    return this.lender.rollbackTransaction(connection);
  }

  public releaseConnection(connection: DatabaseConnection): Promise<void> {
    return this.lender.releaseConnection(connection);
  }

  public destroy(): Promise<void> {
    return Promise.resolve();
  }
}

export class SharedDatabaseDialect implements DatabaseDialectPort {
  #borrowed: Dialect | null = null;

  public constructor(private readonly inner: DatabaseDialectPort) {}

  public get kind(): DatabaseKind {
    return this.inner.kind;
  }

  public get readApart(): ReadApart | null {
    return this.inner.readApart;
  }

  public createDialect(logger: LoggerPort): Dialect {
    const dialect = this.inner.createDialect(logger);
    const parts = {
      createAdapter: () => dialect.createAdapter(),
      createIntrospector: (db: Kysely<unknown>) =>
        dialect.createIntrospector(db),
      createQueryCompiler: () => dialect.createQueryCompiler(),
    };
    return {
      ...parts,
      createDriver: () => {
        const driver = dialect.createDriver();
        this.#borrowed = {
          ...parts,
          createDriver: () => new BorrowedDriver(driver),
        };
        return driver;
      },
    };
  }

  public backUpBeforeMigrating(
    request: DatabaseBackupRequest,
  ): Promise<string | null> {
    return this.inner.backUpBeforeMigrating(request);
  }

  public giveRoomBack(): boolean {
    return this.inner.giveRoomBack();
  }

  public durably<Result>(work: () => Promise<Result>): Promise<Result> {
    return this.inner.durably(work);
  }

  public assertRoomToMigrate(): Promise<void> {
    return this.inner.assertRoomToMigrate();
  }

  public open(): Kysely<unknown> {
    if (this.#borrowed === null) {
      throw new Error("the app has not opened its database yet");
    }
    return new Kysely<unknown>({ dialect: this.#borrowed });
  }
}

export function wholeDatabaseOf(app: INestApplicationContext): Kysely<unknown> {
  const dialect = app.get<symbol, unknown>(DATABASE_DIALECT, { strict: false });
  if (!(dialect instanceof SharedDatabaseDialect)) {
    throw new TypeError("the app does not run on a test database");
  }
  return dialect.open();
}
