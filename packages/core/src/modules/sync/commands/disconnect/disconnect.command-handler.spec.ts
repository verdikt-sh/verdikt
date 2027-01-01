import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CommandBus, CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { CoreProcessModule } from "@repo/core/modules/process/process.module";
import { CoreRepoModule } from "@repo/core/modules/repo/repo.module";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  CONNECTED_ORGANISATION_ID,
  withoutComputerName,
} from "@repo/core/test-utils/server-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const OPEN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};

const SCRIPT = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [{ email: "alex@northwind.dev", password: "pw", role: "member" }],
};

describe("DisconnectCommandHandler", () => {
  let directory: string;
  let module: TestingModule;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-disconnect-"));
    const scriptFile = join(directory, "test-server.json");
    await writeFile(scriptFile, JSON.stringify(SCRIPT));
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      migrations: sqliteMigrations,
      env: { VERDIKT_HOST_ADAPTERS: "fake", VERDIKT_APP_VERSION: "0.1.0" },
      imports: [
        CqrsModule.forRoot(),
        CoreProcessModule.forRoot({ watchdogArgs: [] }),
        CorePreferenceModule,
        CoreRepoModule.forRoot({ pickFolder: () => Promise.resolve(null) }),
        CoreSecretStoreModule.forRoot({ cipher: OPEN }),
        CoreServerModule.forRoot({ scriptFile }),
        CoreSyncModule.forRoot({ scriptFile: null }),
      ],
      overrides: withoutComputerName(),
    }));
    await module.init();
  });

  afterEach(async () => {
    await module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("leaves the organisation", async () => {
    await module.get(ServerService).connect({
      server: "https://verdikt.northwind.dev",
      email: "alex@northwind.dev",
      password: "pw",
    });

    await module.get(CommandBus).execute(
      new DisconnectCommand({
        orgId: CONNECTED_ORGANISATION_ID,
        leavesBehind: false,
      }),
    );

    await expect(module.get(ServerService).connections()).resolves.toEqual([]);
  });

  it("does nothing while the organisation is not connected", async () => {
    await expect(
      module.get(CommandBus).execute(
        new DisconnectCommand({
          orgId: CONNECTED_ORGANISATION_ID,
          leavesBehind: false,
        }),
      ),
    ).resolves.toBeUndefined();
  });
});
