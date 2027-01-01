import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { type DynamicModule, Module } from "@nestjs/common";
import { CommandBus, CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import type { FakeClockAdapter } from "@repo/core/modules/clock/adapters/clock/fake-clock.adapter";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";
import { InMemoryStoredFilesAdapter } from "@repo/core/modules/device-storage/adapters/stored-files/in-memory-stored-files.adapter";
import { STORED_FILES_PORT } from "@repo/core/modules/device-storage/adapters/stored-files/stored-files.port";
import { ChangeStorageChoicesCommand } from "@repo/core/modules/device-storage/commands/change-storage-choices/change-storage-choices.command";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import {
  LOAD_DB,
  type LoadDb,
} from "@repo/core/modules/load/database/load.tables";
import { LoadUploadDomainService } from "@repo/core/modules/load/domain/services/load-upload/load-upload.domain-service";
import {
  DEFAULT_LOAD_TIMINGS,
  LOAD_TIMINGS,
} from "@repo/core/modules/load/load.config";
import { loadRepositories } from "@repo/core/modules/load/load.module";
import { LoadSharerService } from "@repo/core/modules/load/services/load-sharer/load-sharer.service";
import { LoadSharingService } from "@repo/core/modules/load/services/load-sharing/load-sharing.service";
import { LoadUploadService } from "@repo/core/modules/load/services/load-upload/load-upload.service";
import { UnsentLoadService } from "@repo/core/modules/load/services/unsent-load/unsent-load.service";
import { WaitingLoadService } from "@repo/core/modules/load/services/waiting-load/waiting-load.service";
import type { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { FakeLoadShelf } from "@repo/core/modules/server/adapters/server-api/fake-load-shelf.fixture";
import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import {
  type LoadHoursStored,
  type LoadHourUpload,
  SERVER_API_PORT,
  type ServerAnswer,
  type SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import { FakeSystemAdapter } from "@repo/core/modules/system/adapters/system/fake-system.adapter";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  RecordingServer,
  withoutComputerName,
} from "@repo/core/test-utils/server-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";

export const UPLOAD_REPO = "0190a3c2-7b1e-7c00-8000-0000000000e1";

export const UPLOAD_TASK = "0190a3c2-7b1e-7c00-8000-0000000000e2";

const ACCOUNTS = [
  { email: "alex@northwind.dev", password: "correct-horse", role: "member" },
] as const;

const SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  features: ["load"],
  accounts: [...ACCOUNTS],
};

type LoadAnswer = ServerAnswer<LoadHoursStored>;

class RecordingLoadShelf extends FakeLoadShelf {
  public readonly batches: LoadHourUpload[][] = [];
  public readonly shared: boolean[] = [];
  public failing: LoadAnswer | null = null;
  public sharingFails = false;
  public storedBeforeFailing = 0;

  public override putHours(
    session: SessionKey,
    rows: readonly LoadHourUpload[],
  ): Promise<LoadAnswer> {
    this.batches.push([...rows]);
    return this.failing === null ||
      this.batches.length <= this.storedBeforeFailing
      ? super.putHours(session, rows)
      : Promise.resolve(this.failing);
  }

  public override share(
    session: SessionKey,
    shares: boolean,
  ): Promise<ServerAnswer<null>> {
    if (this.sharingFails) {
      return Promise.resolve({ ok: false, failure: "unreachable" });
    }
    this.shared.push(shares);
    return super.share(session, shares);
  }
}

class LoadServer extends RecordingServer {
  public override readonly load = new RecordingLoadShelf((session) =>
    this.member(session),
  );
}

class StubRepos {
  public known() {
    return Promise.resolve([
      { id: UPLOAD_REPO, root: "/work/shop", name: "shop" },
    ]);
  }

  public remoteOf() {
    return Promise.resolve("github.com/acme/shop");
  }
}

class StubTasks {
  public summaries() {
    return Promise.resolve([{ taskId: UPLOAD_TASK, repoName: "shop" }]);
  }
}

@Module({})
class LoadUploadTestingModule {
  public static with(system: FakeSystemAdapter): DynamicModule {
    return {
      module: LoadUploadTestingModule,
      imports: [CoreDeviceStorageModule],
      providers: [
        ...loadRepositories(),
        { provide: LOAD_TIMINGS, useValue: DEFAULT_LOAD_TIMINGS },
        { provide: RepoService, useValue: new StubRepos() },
        { provide: TaskService, useValue: new StubTasks() },
        { provide: SystemService, useValue: new SystemService(system) },
        LoadUploadDomainService,
        LoadSharerService,
        WaitingLoadService,
        UnsentLoadService,
        LoadUploadService,
        LoadSharingService,
      ],
    };
  }
}

export interface LoadUploadBed {
  module: TestingModule;
  logger: FakeLoggerAdapter;
  clock: FakeClockAdapter;
  db: LoadDb;
  api: LoadServer;
  server: ServerService;
  storage: DeviceStorageService;
  uploads: LoadUploadService;
  sharing: LoadSharingService;
  connect: () => Promise<void>;
  orgId: () => string;
  check: () => Promise<void>;
  membership: () => ReturnType<ServerService["membership"]>;
  share: (since: string) => Promise<void>;
  shareNoMore: () => Promise<void>;
  settle: () => Promise<void>;
}

export async function writeLoadUploadScript(
  directory: string,
  changes: Partial<FakeServerScriptInput> = {},
): Promise<void> {
  await writeFile(
    join(directory, "test-server.json"),
    JSON.stringify({ ...SCRIPT, ...changes }),
  );
}

export async function bootLoadUploads(
  directory: string,
): Promise<LoadUploadBed> {
  const scriptFile = join(directory, "test-server.json");
  const api = new LoadServer(scriptFile);
  const { module, logger, clock } = await createCoreTestingModule({
    dialect: new InMemoryDatabaseDialectAdapter(),
    migrations: sqliteMigrations,
    env: {
      VERDIKT_HOST_ADAPTERS: "native",
      VERDIKT_APP_VERSION: "0.1.0",
      VERDIKT_DB_PATH: join(directory, "app.db"),
    },
    imports: [
      CqrsModule.forRoot(),
      CoreSecretStoreModule.forRoot({
        cipher: {
          encrypt: (plain: string) => Promise.resolve(plain),
          decrypt: (cipher: string) => Promise.resolve(cipher),
        },
      }),
      CoreServerModule.forRoot({ scriptFile }),
      LoadUploadTestingModule.with(new FakeSystemAdapter()),
    ],
    overrides: [
      {
        provide: STORED_FILES_PORT,
        useValue: new InMemoryStoredFilesAdapter(),
      },
      { provide: SERVER_API_PORT, useValue: api },
      ...withoutComputerName(),
    ],
  });
  await module.init();
  const uploads = module.get(LoadUploadService);
  const server = module.get(ServerService);
  const storage = module.get(DeviceStorageService);
  const settle = () => uploads.handle();
  let orgId = "";
  const choose = (load: boolean) =>
    module.get(CommandBus).execute(
      new ChangeStorageChoicesCommand({
        change: { type: "choose", scope: orgId, keep: {}, send: { load } },
      }),
    );
  return {
    module,
    logger,
    clock,
    db: module.get(LOAD_DB),
    api,
    server,
    storage,
    uploads,
    sharing: module.get(LoadSharingService),
    orgId: () => orgId,
    check: () => server.check(orgId),
    membership: () => server.membership(orgId),
    connect: async () => {
      ({ orgId } = await server.connect({
        server: "https://verdikt.northwind.dev",
        email: ACCOUNTS[0].email,
        password: ACCOUNTS[0].password,
      }));
      await server.check(orgId);
    },
    share: async (since) => {
      const now = clock.now();
      clock.set(new Date(since));
      await choose(true);
      await storage.sendingSince(orgId, "load");
      clock.set(now);
    },
    shareNoMore: () => choose(false),
    settle,
  };
}
