import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CommandBus, CqrsModule, QueryBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { FAKE_ORGANISATION_ID } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import { ConnectServerCommand } from "@repo/core/modules/server/commands/connect-server/connect-server.command";
import { SignOutDeviceCommand } from "@repo/core/modules/server/commands/sign-out-device/sign-out-device.command";
import { ServerSessionEndedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ListDevicesQuery } from "@repo/core/modules/server/queries/list-devices/list-devices.query";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { withoutComputerName } from "@repo/core/test-utils/server-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ORG = FAKE_ORGANISATION_ID;

const OPEN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};

describe("ListDevicesQueryHandler and SignOutDeviceCommandHandler", () => {
  let directory: string;
  let module: TestingModule;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-list-devices-"));
    const scriptFile = join(directory, "test-server.json");
    await writeFile(
      scriptFile,
      JSON.stringify({
        answers: "ok",
        organisation: "Northwind",
        release: "0.1.0",
        protocol: 1,
        appFloor: { protocol: 1, release: "0.1.0" },
        accounts: [
          { email: "alex@northwind.dev", password: "pw", role: "member" },
        ],
        devices: [
          {
            id: "mac-mini",
            name: "Mac mini (office)",
            appVersion: "0.1.0",
            signedInAt: "2026-10-14T09:00:00.000Z",
            lastActiveAt: "2026-11-11T09:00:00.000Z",
          },
        ],
      }),
    );
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      migrations: sqliteMigrations,
      env: {
        VERDIKT_HOST_ADAPTERS: "fake",
        VERDIKT_APP_VERSION: "0.1.0",
      },
      imports: [
        CqrsModule.forRoot(),
        CoreSecretStoreModule.forRoot({ cipher: OPEN }),
        CoreServerModule.forRoot({ scriptFile }),
      ],
      overrides: withoutComputerName(),
    }));
    await module.init();
  });

  afterEach(async () => {
    await module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("says the session ended while the app is solo", async () => {
    await expect(
      module.get(QueryBus).execute(new ListDevicesQuery({ orgId: ORG })),
    ).rejects.toThrow(ServerSessionEndedException);
  });

  it("lists this device and the account's other devices, then without the one signed out", async () => {
    await module.get(CommandBus).execute(
      new ConnectServerCommand({
        server: "https://verdikt.northwind.dev",
        email: "alex@northwind.dev",
        password: "pw",
      }),
    );

    await expect(
      module.get(QueryBus).execute(new ListDevicesQuery({ orgId: ORG })),
    ).resolves.toEqual({
      devices: [
        expect.objectContaining({ appVersion: "0.1.0", current: true }),
        {
          id: "mac-mini",
          name: "Mac mini (office)",
          appVersion: "0.1.0",
          signedInAt: "2026-10-14T09:00:00.000Z",
          lastActiveAt: "2026-11-11T09:00:00.000Z",
          current: false,
        },
      ],
    });

    await module
      .get(CommandBus)
      .execute(new SignOutDeviceCommand({ orgId: ORG, deviceId: "mac-mini" }));

    await expect(
      module.get(QueryBus).execute(new ListDevicesQuery({ orgId: ORG })),
    ).resolves.toEqual({
      devices: [expect.objectContaining({ current: true })],
    });
  });
});
