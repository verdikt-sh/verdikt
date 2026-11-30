import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { CqrsModule, EventBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { ACCOUNT_NAME_PORT } from "@repo/core/modules/server/adapters/account-name/account-name.port";
import { FakeAccountNameAdapter } from "@repo/core/modules/server/adapters/account-name/fake-account-name.adapter";
import { DEVICE_NAME_PORT } from "@repo/core/modules/server/adapters/device-name/device-name.port";
import { FakeDeviceNameAdapter } from "@repo/core/modules/server/adapters/device-name/fake-device-name.adapter";
import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import { SERVER_API_PORT } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  RecordingServer,
  type StubCipher,
} from "@repo/core/test-utils/server-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { z } from "zod";

export const SERVER_SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "member" },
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
  session: "valid",
  links: [],
};

export const CONNECT_INPUT = {
  server: "verdikt.northwind.dev",
  email: "alex@northwind.dev",
  password: "correct-horse",
};

const SESSION_SECRET = "server-session";

const secretsFileSchema = z.object({
  secrets: z.record(z.string(), z.string()),
});

const keptSessionSchema = z.object({
  value: z.looseObject({}),
});

export async function keepSessionSecret(
  directory: string,
  session: string,
): Promise<void> {
  await writeFile(
    join(directory, "secrets.json"),
    JSON.stringify({
      version: 1,
      secrets: { [SESSION_SECRET]: Buffer.from(session).toString("base64") },
    }),
  );
}

export async function keptSessionSecret(directory: string): Promise<string> {
  const file = secretsFileSchema.parse(
    JSON.parse(await readFile(join(directory, "secrets.json"), "utf8")),
  );
  return Buffer.from(file.secrets[SESSION_SECRET] ?? "", "base64").toString();
}

export async function keepSessionSecretInVersion2(
  directory: string,
): Promise<void> {
  const { value } = keptSessionSchema.parse(
    JSON.parse(await keptSessionSecret(directory)),
  );
  const { organisationId: _org, memberId: _member, ...older } = value;
  await keepSessionSecret(directory, JSON.stringify({ v: 2, value: older }));
}

export interface BootedServer {
  service: ServerService;
  server: RecordingServer;
  events: EventBus;
  module: TestingModule;
}

export function announced(events: EventBus): string[] {
  const heard: string[] = [];
  events.subscribe((event) => {
    if (event instanceof ServerStateChangedEvent) {
      heard.push(event.connected ? "connected" : "solo");
    }
  });
  return heard;
}

export async function bootServerService({
  directory,
  scriptFile,
  cipher,
}: {
  directory: string;
  scriptFile: string;
  cipher: StubCipher;
}): Promise<BootedServer> {
  const server = new RecordingServer(scriptFile);
  const { module } = await createCoreTestingModule({
    dialect: new InMemoryDatabaseDialectAdapter(),
    migrations: sqliteMigrations,
    env: {
      VERDIKT_HOST_ADAPTERS: "native",
      VERDIKT_APP_VERSION: "0.1.0",
      VERDIKT_DB_PATH: join(directory, "app.db"),
    },
    imports: [
      CqrsModule.forRoot(),
      CoreSecretStoreModule.forRoot({ cipher }),
      CoreServerModule.forRoot({ scriptFile }),
    ],
    overrides: [
      { provide: SERVER_API_PORT, useValue: server },
      {
        provide: DEVICE_NAME_PORT,
        useValue: new FakeDeviceNameAdapter("MacBook Pro 14″"),
      },
      { provide: ACCOUNT_NAME_PORT, useValue: new FakeAccountNameAdapter() },
    ],
  });
  await module.init();
  return {
    service: module.get(ServerService),
    server,
    events: module.get(EventBus),
    module,
  };
}
