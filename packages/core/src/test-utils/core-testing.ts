import type { DynamicModule, InjectionToken, Type } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { CLOCK_PORT } from "@repo/core/modules/clock/adapters/clock/clock.port";
import { FakeClockAdapter } from "@repo/core/modules/clock/adapters/clock/fake-clock.adapter";
import { CoreClockModule } from "@repo/core/modules/clock/clock.module";
import { CoreConfigModule } from "@repo/core/modules/config/config.module";
import type { DatabaseDialectPort } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { CoreLoggingModule } from "@repo/core/modules/logging/logging.module";
import { InMemorySecretStoreAdapter } from "@repo/core/modules/secret-store/adapters/secret-store/in-memory-secret-store.adapter";
import {
  SECRET_STORE_PORT,
  type SecretCipher,
} from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { alreadyMigrated } from "@repo/core/test-utils/migrated-database";
import { silentNotificationsFor } from "@repo/core/test-utils/silent-notifications";
import { SharedDatabaseDialect } from "@repo/core/test-utils/whole-database";
import type { Migrations } from "@repo/db/migrator/database-migrator";
import type { ColumnsByTable } from "@repo/db/table-columns/table-columns";

export interface CoreTestingModule {
  module: TestingModule;
  logger: FakeLoggerAdapter;
  clock: FakeClockAdapter;
}

const OPEN_CIPHER: SecretCipher = {
  encrypt: (plain) => Promise.resolve(plain),
  decrypt: (cipher) => Promise.resolve(cipher),
};

function keepsSecrets(imports: readonly (Type | DynamicModule)[]): boolean {
  return imports.some(
    (imported) =>
      imported === CoreSecretStoreModule ||
      ("module" in imported && imported.module === CoreSecretStoreModule),
  );
}

export async function createCoreTestingModule(options: {
  dialect: DatabaseDialectPort;
  migrations?: Migrations;
  columns?: ColumnsByTable;
  env?: Record<string, string>;
  imports?: (Type | DynamicModule)[];
  overrides?: { provide: InjectionToken; useValue: unknown }[];
}): Promise<CoreTestingModule> {
  const logger = new FakeLoggerAdapter();
  const clock = new FakeClockAdapter();
  const dialect = await alreadyMigrated(
    options.dialect,
    options.migrations ?? null,
  );
  const imports = options.imports ?? [];
  const secretsInMemory = !keepsSecrets(imports);
  const builder = Test.createTestingModule({
    imports: [
      CoreConfigModule.forRoot({
        configOptions: {
          ignoreEnvFile: true,
          skipProcessEnv: true,
          load: [() => options.env ?? {}],
        },
      }),
      CoreLoggingModule.forRoot({
        service: "test",
        useFactory: () => logger,
      }),
      CoreClockModule,
      CoreDatabaseModule.forRoot({
        useFactory: () => new SharedDatabaseDialect(dialect),
        ...(options.migrations === undefined
          ? {}
          : { migrations: options.migrations }),
        ...(options.columns === undefined ? {} : { columns: options.columns }),
      }),
      ...(secretsInMemory
        ? [CoreSecretStoreModule.forRoot({ cipher: OPEN_CIPHER })]
        : []),
      ...silentNotificationsFor(imports),
      ...imports,
    ],
  });
  builder.overrideProvider(CLOCK_PORT).useValue(clock);
  if (secretsInMemory) {
    builder
      .overrideProvider(SECRET_STORE_PORT)
      .useValue(new InMemorySecretStoreAdapter());
  }
  for (const { provide, useValue } of options.overrides ?? []) {
    builder.overrideProvider(provide).useValue(useValue);
  }
  const module = await builder.compile();

  return { module, logger, clock };
}
