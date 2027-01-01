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
import { WakeSyncCommand } from "@repo/core/modules/sync/commands/wake-sync/wake-sync.command";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import {
  type CoreTestingModule,
  createCoreTestingModule,
} from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { withoutComputerName } from "@repo/core/test-utils/server-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

describe("WakeSyncCommandHandler", () => {
  let directory: string;
  let module: TestingModule;
  let logger: CoreTestingModule["logger"];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-wake-sync-"));
    const scriptFile = join(directory, "test-server.json");
    await writeFile(scriptFile, JSON.stringify(SCRIPT));
    ({ module, logger } = await createCoreTestingModule({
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

  function spied() {
    return {
      check: vi.spyOn(module.get(ServerService), "check"),
      close: vi.spyOn(module.get(SyncPokeService), "close"),
    };
  }

  it("closes the poke socket it presumes dead and checks the server", async () => {
    await module.get(ServerService).connect({
      server: "https://verdikt.northwind.dev",
      email: "alex@northwind.dev",
      password: "pw",
    });
    const { check, close } = spied();

    await module.get(CommandBus).execute(new WakeSyncCommand({ orgId: null }));

    expect([close.mock.calls.length, check.mock.calls.length]).toEqual([1, 1]);
  });

  it("starts a new reach before anything else, then learns again what the server offers", async () => {
    const server = module.get(ServerService);
    const { orgId } = await server.connect({
      server: "https://verdikt.northwind.dev",
      email: "alex@northwind.dev",
      password: "pw",
    });
    const before = server.reachOf(orgId)?.id ?? 0;

    const woken = module
      .get(CommandBus)
      .execute(new WakeSyncCommand({ orgId: null }));

    expect(server.reachOf(orgId)).toEqual({
      id: before + 1,
      knowsOffer: false,
    });
    await woken;
    expect(server.reachOf(orgId)).toEqual({ id: before + 1, knowsOffer: true });
  });

  it("says in the log a check that fails, and leaves the socket closed until the next trigger", async () => {
    await module.get(ServerService).connect({
      server: "https://verdikt.northwind.dev",
      email: "alex@northwind.dev",
      password: "pw",
    });
    const { check } = spied();
    check.mockRejectedValueOnce(new Error("the keychain is locked"));

    await module.get(CommandBus).execute(new WakeSyncCommand({ orgId: null }));

    expect(logger.messages("warn")).toContain(
      "the server could not be checked after a wake",
    );
  });

  it("does nothing while the app is solo", async () => {
    const { check, close } = spied();

    await module.get(CommandBus).execute(new WakeSyncCommand({ orgId: null }));

    expect([close.mock.calls.length, check.mock.calls.length]).toEqual([0, 0]);
  });
});
