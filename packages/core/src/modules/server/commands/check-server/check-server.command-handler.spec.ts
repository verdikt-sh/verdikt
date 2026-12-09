import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CommandBus, CqrsModule, EventBus, QueryBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { FAKE_ORGANISATION_ID } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import { CheckServerCommand } from "@repo/core/modules/server/commands/check-server/check-server.command";
import { ConnectServerCommand } from "@repo/core/modules/server/commands/connect-server/connect-server.command";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { ServerSessionEndedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { GetServerQuery } from "@repo/core/modules/server/queries/get-server/get-server.query";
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

const SCRIPT = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [{ email: "alex@northwind.dev", password: "pw", role: "member" }],
};

describe("CheckServerCommandHandler", () => {
  let directory: string;
  let scriptFile: string;
  let module: TestingModule;
  let heard: string[];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-check-server-"));
    scriptFile = join(directory, "test-server.json");
    await writeFile(scriptFile, JSON.stringify(SCRIPT));
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      migrations: sqliteMigrations,
      env: { VERDIKT_HOST_ADAPTERS: "fake", VERDIKT_APP_VERSION: "0.1.0" },
      imports: [
        CqrsModule.forRoot(),
        CoreSecretStoreModule.forRoot({ cipher: OPEN }),
        CoreServerModule.forRoot({ scriptFile }),
      ],
      overrides: withoutComputerName(),
    }));
    await module.init();
    heard = [];
    module.get(EventBus).subscribe((event) => {
      if (event instanceof ServerStateChangedEvent) {
        heard.push(event.connected ? "changed, connected" : "changed, solo");
      }
      if (event instanceof ServerCheckedEvent) {
        heard.push("checked");
      }
    });
    await module.get(CommandBus).execute(
      new ConnectServerCommand({
        server: "https://verdikt.northwind.dev",
        email: "alex@northwind.dev",
        password: "pw",
      }),
    );
  });

  afterEach(async () => {
    await module.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function script(changes: Record<string, unknown>): Promise<void> {
    await writeFile(scriptFile, JSON.stringify({ ...SCRIPT, ...changes }));
  }

  async function check(): Promise<string[]> {
    heard.length = 0;
    await module
      .get(CommandBus)
      .execute(new CheckServerCommand({ orgId: ORG }));
    return heard;
  }

  async function linkNow(): Promise<string | null> {
    const { connections } = await module
      .get(QueryBus)
      .execute(new GetServerQuery());
    return connections[0]?.link ?? null;
  }

  it("answers that the server is unreachable through server.get, and fails nothing", async () => {
    await writeFile(
      scriptFile,
      JSON.stringify({ ...SCRIPT, answers: "unreachable" }),
    );

    await module
      .get(CommandBus)
      .execute(new CheckServerCommand({ orgId: ORG }));

    await expect(linkNow()).resolves.toBe("unreachable");
  });

  it("says the session ended, and server.get answers solo, once the server revoked it", async () => {
    await writeFile(
      scriptFile,
      JSON.stringify({ ...SCRIPT, session: "revoked" }),
    );

    await expect(
      module.get(CommandBus).execute(new CheckServerCommand({ orgId: ORG })),
    ).rejects.toThrow(ServerSessionEndedException);
    await expect(linkNow()).resolves.toBeNull();
  });

  describe("the changes it announces", () => {
    it("announced the session Connect kept", () => {
      expect(heard).toEqual(["changed, connected"]);
    });

    it("announces the end of a check that changed nothing", async () => {
      await expect(check()).resolves.toEqual(["checked"]);
    });

    it("announces a link that becomes unreachable, then reachable again", async () => {
      await script({ answers: "unreachable" });

      await expect(check()).resolves.toEqual(["changed, connected", "checked"]);

      await script({});

      await expect(check()).resolves.toEqual(["changed, connected", "checked"]);
    });

    it("announces a compatibility verdict that changes, and the one that lifts it", async () => {
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });

      await expect(check()).resolves.toEqual(["changed, connected", "checked"]);

      await script({});

      await expect(check()).resolves.toEqual(["changed, connected", "checked"]);
    });

    it("announces the identity the server answers now", async () => {
      await script({ organisation: "Northwind Traders" });

      await expect(check()).resolves.toEqual(["changed, connected", "checked"]);
    });

    it("announces the return to solo when the server ends the session", async () => {
      await script({ session: "revoked" });

      await expect(check()).rejects.toThrow(ServerSessionEndedException);
      expect(heard).toEqual(["changed, solo", "checked"]);
    });

    it("announces one check for checks asked at the same time", async () => {
      heard.length = 0;

      await Promise.all([
        module.get(CommandBus).execute(new CheckServerCommand({ orgId: ORG })),
        module.get(CommandBus).execute(new CheckServerCommand({ orgId: ORG })),
      ]);

      expect(heard).toEqual(["checked"]);
    });
  });
});
