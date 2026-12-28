import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CommandBus, CqrsModule, QueryBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import {
  FAKE_ORGANISATION_ID,
  memberIdOf,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import { CheckServerCommand } from "@repo/core/modules/server/commands/check-server/check-server.command";
import { ConnectServerCommand } from "@repo/core/modules/server/commands/connect-server/connect-server.command";
import { GetServerQuery } from "@repo/core/modules/server/queries/get-server/get-server.query";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerFeaturesService } from "@repo/core/modules/server/services/server-features/server-features.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { withoutComputerName } from "@repo/core/test-utils/server-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import {
  CONVERSATION_DELETION_FEATURE,
  CONVERSATIONS_FEATURE,
  INSIGHTS_MINE_FEATURE,
  MEMBER_NAMES_FEATURE,
} from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = FAKE_ORGANISATION_ID;

const MUTED = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

const SCRIPT = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [{ email: "alex@northwind.dev", password: "pw", role: "admin" }],
};

describe("GetServerQueryHandler", () => {
  let directory: string;
  let scriptFile: string;
  let module: TestingModule;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-get-server-"));
    scriptFile = join(directory, "test-server.json");
    await writeFile(scriptFile, JSON.stringify(SCRIPT));
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      migrations: sqliteMigrations,
      env: { VERDIKT_HOST_ADAPTERS: "fake", VERDIKT_APP_VERSION: "0.1.0" },
      imports: [
        CqrsModule.forRoot(),
        CoreSecretStoreModule.forRoot({ cipher: MUTED }),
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

  it("answers no connection, and Personal shown, before any connection", async () => {
    await expect(
      module.get(QueryBus).execute(new GetServerQuery()),
    ).resolves.toEqual({ connections: [], shown: null });
  });

  it("answers the organisation, the server and the account once connected", async () => {
    await module.get(CommandBus).execute(
      new ConnectServerCommand({
        server: "https://verdikt.northwind.dev",
        email: "alex@northwind.dev",
        password: "pw",
      }),
    );

    await expect(
      module.get(QueryBus).execute(new GetServerQuery()),
    ).resolves.toEqual({
      connections: [
        {
          orgId: ORG,
          organisation: { name: "Northwind" },
          server: {
            origin: "https://verdikt.northwind.dev",
            host: "verdikt.northwind.dev",
          },
          account: { email: "alex@northwind.dev", role: "admin", name: null },
          link: "reachable",
          incompatibility: null,
          copiesConversations: false,
          deletesConversations: false,
          membersReadInsights: false,
        },
      ],
      shown: ORG,
    });
  });

  it("names the account as the member directory of the organisation does", async () => {
    await writeFile(
      scriptFile,
      JSON.stringify({
        ...SCRIPT,
        features: [MEMBER_NAMES_FEATURE],
        members: [
          {
            id: memberIdOf("alex@northwind.dev"),
            name: "Alex Martin",
            email: "alex@northwind.dev",
            role: "admin",
            deviceCount: 1,
          },
        ],
      }),
    );
    await module.get(CommandBus).execute(
      new ConnectServerCommand({
        server: "https://verdikt.northwind.dev",
        email: "alex@northwind.dev",
        password: "pw",
      }),
    );

    await vi.waitFor(async () => {
      await expect(
        module.get(QueryBus).execute(new GetServerQuery()),
      ).resolves.toMatchObject({
        connections: [{ account: { name: "Alex Martin" } }],
      });
    });
  });

  async function connectedThenScripted(changes: object): Promise<void> {
    await module.get(CommandBus).execute(
      new ConnectServerCommand({
        server: "https://verdikt.northwind.dev",
        email: "alex@northwind.dev",
        password: "pw",
      }),
    );
    await writeFile(scriptFile, JSON.stringify({ ...SCRIPT, ...changes }));
    await module
      .get(CommandBus)
      .execute(new CheckServerCommand({ orgId: ORG }));
  }

  it.each([
    { named: [CONVERSATIONS_FEATURE], copies: true },
    { named: [], copies: false },
  ])(
    "says whether the server copies conversations, from the features $named it names (ADR-0112)",
    async ({ named, copies }) => {
      await connectedThenScripted({ features: named });

      await expect(
        module.get(QueryBus).execute(new GetServerQuery()),
      ).resolves.toMatchObject({
        connections: [{ copiesConversations: copies }],
      });
    },
  );

  it("does not know whether the server copies conversations until it answers in this launch", async () => {
    await connectedThenScripted({ features: [CONVERSATIONS_FEATURE] });
    module.get(ServerFeaturesService).follow(ORG, null);

    await expect(
      module.get(QueryBus).execute(new GetServerQuery()),
    ).resolves.toMatchObject({ connections: [{ copiesConversations: null }] });
  });

  it.each([
    { named: [], copies: null },
    { named: [CONVERSATIONS_FEATURE], copies: true },
  ])(
    "no longer takes a server out of reach that named $named for one that copies no conversations",
    async ({ named, copies }) => {
      await connectedThenScripted({ features: named });
      await writeFile(
        scriptFile,
        JSON.stringify({ ...SCRIPT, features: named, answers: "unreachable" }),
      );
      await module
        .get(CommandBus)
        .execute(new CheckServerCommand({ orgId: ORG }));

      await expect(
        module.get(QueryBus).execute(new GetServerQuery()),
      ).resolves.toMatchObject({
        connections: [{ link: "unreachable", copiesConversations: copies }],
      });
    },
  );

  it("does not know whether an incompatible server copies conversations, since the copy may start once both are up to date", async () => {
    await connectedThenScripted({
      features: [CONVERSATIONS_FEATURE],
      appFloor: { protocol: 2, release: "0.4.0" },
    });

    await expect(
      module.get(QueryBus).execute(new GetServerQuery()),
    ).resolves.toMatchObject({ connections: [{ copiesConversations: null }] });
  });

  it.each([
    { named: [CONVERSATION_DELETION_FEATURE], deletes: true },
    { named: [CONVERSATIONS_FEATURE], deletes: false },
  ])(
    "says whether the server can delete the conversations it copied, from the features $named it names (ADR-0267)",
    async ({ named, deletes }) => {
      await connectedThenScripted({ features: named });

      await expect(
        module.get(QueryBus).execute(new GetServerQuery()),
      ).resolves.toMatchObject({
        connections: [{ deletesConversations: deletes }],
      });
    },
  );

  it.each([
    { named: [INSIGHTS_MINE_FEATURE], read: true },
    { named: [], read: false },
  ])(
    "says whether members read their own part of Insights, from the features $named it names",
    async ({ named, read }) => {
      await connectedThenScripted({ features: named });

      await expect(
        module.get(QueryBus).execute(new GetServerQuery()),
      ).resolves.toMatchObject({
        connections: [{ membersReadInsights: read }],
      });
    },
  );

  it("does not know whether the server can delete conversations until it answers in this launch", async () => {
    await connectedThenScripted({ features: [CONVERSATION_DELETION_FEATURE] });
    module.get(ServerFeaturesService).follow(ORG, null);

    await expect(
      module.get(QueryBus).execute(new GetServerQuery()),
    ).resolves.toMatchObject({ connections: [{ deletesConversations: null }] });
  });

  it("answers the app is too old once a check finds it so", async () => {
    await connectedThenScripted({
      appFloor: { protocol: 2, release: "0.4.0" },
    });

    await expect(
      module.get(QueryBus).execute(new GetServerQuery()),
    ).resolves.toMatchObject({
      connections: [
        {
          incompatibility: {
            outdated: "app",
            version: "0.1.0",
            neededVersion: "0.4.0",
          },
        },
      ],
    });
  });

  it("answers the server is too old once a check finds it so", async () => {
    await connectedThenScripted({ protocol: 0, release: "0.0.9" });

    await expect(
      module.get(QueryBus).execute(new GetServerQuery()),
    ).resolves.toMatchObject({
      connections: [
        {
          incompatibility: {
            outdated: "server",
            version: "0.0.9",
            neededVersion: "0.1.0",
          },
        },
      ],
    });
  });
});
