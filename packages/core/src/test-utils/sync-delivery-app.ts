import { join } from "node:path";

import type { DynamicModule } from "@nestjs/common";
import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import { GIT_PORT } from "@repo/core/modules/git/adapters/git/git.port";
import { InMemorySecretStoreAdapter } from "@repo/core/modules/secret-store/adapters/secret-store/in-memory-secret-store.adapter";
import {
  SECRET_STORE_PORT,
  type SecretStorePort,
} from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { SERVER_API_PORT } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import type { InMemoryLockedCopiesDiskAdapter } from "@repo/core/modules/worktree/adapters/locked-copies-disk/in-memory-locked-copies-disk.adapter";
import { LOCKED_COPIES_DISK_PORT } from "@repo/core/modules/worktree/adapters/locked-copies-disk/locked-copies-disk.port";
import { WORKTREE_DISK_PORT } from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import {
  bootDocuments,
  type DocumentBed,
} from "@repo/core/test-utils/document-testing";
import {
  RecordingServer,
  withoutComputerName,
} from "@repo/core/test-utils/server-testing";
import type { TaskCreationBedOptions } from "@repo/core/test-utils/task-creation-testing";

const OPEN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};

export const SCRIPT_FILE = "test-server.json";

export const DATABASE_FILE = "app.db";

export interface Keychain {
  locked: boolean;
  held: Promise<void> | null;
}

type Machine = Pick<DocumentBed, "git" | "disk"> & {
  copies: InMemoryLockedCopiesDiskAdapter;
};

export interface Outside {
  directory: string;
  keychain: Keychain;
  secrets: SecretStorePort;
  api: RecordingServer;
  machine: Machine | null;
  features: readonly string[];
  imports: readonly DynamicModule[];
}

export async function openDeliveryApp(
  { directory, secrets, api, machine, imports }: Outside,
  {
    onDisk,
    beforeInit = () => undefined,
  }: {
    onDisk: boolean;
    beforeInit?: NonNullable<TaskCreationBedOptions["beforeInit"]>;
  },
): Promise<DocumentBed> {
  const bed = await bootDocuments({
    beforeInit,
    ...(onDisk
      ? {
          dialect: new SqliteDatabaseDialectAdapter({
            filename: join(directory, DATABASE_FILE),
          }),
        }
      : {}),
    env: { VERDIKT_APP_VERSION: "0.1.0" },
    imports: [
      CoreSecretStoreModule.forRoot({ cipher: OPEN }),
      CoreServerModule.forRoot({
        scriptFile: join(directory, SCRIPT_FILE),
      }),
      CoreSyncModule.forRoot({ scriptFile: null }),
      ...imports,
    ],
    overrides: [
      ...withoutComputerName(),
      { provide: SERVER_API_PORT, useValue: api },
      { provide: SECRET_STORE_PORT, useValue: secrets },
      ...(machine === null
        ? []
        : [
            { provide: WORKTREE_DISK_PORT, useValue: machine.disk },
            { provide: GIT_PORT, useValue: machine.git },
            { provide: LOCKED_COPIES_DISK_PORT, useValue: machine.copies },
          ]),
    ],
  });
  return machine === null
    ? bed
    : { ...bed, git: machine.git, disk: machine.disk };
}

export function secretsOf(keychain: Keychain): InMemorySecretStoreAdapter {
  return new InMemorySecretStoreAdapter({
    encrypt: async (plain) => {
      await keychain.held;
      return keychain.locked ? null : plain;
    },
    decrypt: (cipher) => Promise.resolve(keychain.locked ? null : cipher),
  });
}
