import { CommandBus, CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { ConnectServerCommand } from "@repo/core/modules/server/commands/connect-server/connect-server.command";
import { ServerUnreachableException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { withoutComputerName } from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const MUTED = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

describe("ConnectServerCommandHandler", () => {
  let module: TestingModule;

  beforeEach(async () => {
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      env: { VERDIKT_HOST_ADAPTERS: "fake" },
      imports: [
        CqrsModule.forRoot(),
        CoreSecretStoreModule.forRoot({ cipher: MUTED }),
        CoreServerModule.forRoot({ scriptFile: null }),
      ],
      overrides: withoutComputerName(),
    }));
    await module.init();
  });

  afterEach(async () => {
    await module.close();
  });

  it("says the server is unreachable while no server answers, and stays solo", async () => {
    await expect(
      module.get(CommandBus).execute(
        new ConnectServerCommand({
          server: "https://verdikt.northwind.dev",
          email: "alex@northwind.dev",
          password: "pw",
        }),
      ),
    ).rejects.toThrow(ServerUnreachableException);
    await expect(module.get(ServerService).sessionState()).resolves.toBe(
      "signed-out",
    );
  });
});
