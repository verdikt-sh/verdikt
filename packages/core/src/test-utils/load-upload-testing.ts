import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { type DynamicModule, Module } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import type { FakeClockAdapter } from "@repo/core/modules/clock/adapters/clock/fake-clock.adapter";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";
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
import type { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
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
import { TaskAggregate } from "@repo/core/modules/task/domain/task/task.aggregate";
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

export const BED_ORGANISATION = "the organisation the bed connects to";

export interface UploadTask {
  taskId: string;
  repoName: string;
  orgId: string;
}

class StubTasks {
  private readonly tasks: UploadTask[] = [
    { taskId: UPLOAD_TASK, repoName: "shop", orgId: BED_ORGANISATION },
  ];
  private connected = "";

  public summaries() {
    return Promise.resolve(
      this.tasks.map((task) => ({
        ...task,
        orgId: task.orgId === BED_ORGANISATION ? this.connected : task.orgId,
      })),
    );
  }

  public spaceOf(orgId: string, attached: ReadonlySet<string>): string | null {
    return TaskAggregate.spaceOf(orgId, attached);
  }

  public add(tasks: readonly UploadTask[]): void {
    this.tasks.push(...tasks);
  }

  public connectTo(orgId: string): void {
    this.connected = orgId;
  }
}

@Module({})
class LoadUploadTestingModule {
  public static with(
    system: FakeSystemAdapter,
    tasks: StubTasks,
  ): DynamicModule {
    return {
      module: LoadUploadTestingModule,
      imports: [CorePreferenceModule],
      providers: [
        ...loadRepositories(),
        { provide: LOAD_TIMINGS, useValue: DEFAULT_LOAD_TIMINGS },
        { provide: RepoService, useValue: new StubRepos() },
        { provide: TaskService, useValue: tasks },
        { provide: SystemService, useValue: new SystemService(system) },
        LoadUploadDomainService,
        LoadSharerService,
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
  preferences: PreferenceService;
  uploads: LoadUploadService;
  sharing: LoadSharingService;
  connect: () => Promise<void>;
  orgId: () => string;
  check: () => Promise<void>;
  membership: () => ReturnType<ServerService["membership"]>;
  addTasks: (tasks: readonly UploadTask[]) => void;
  share: (since: string) => Promise<void>;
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
  const tasks = new StubTasks();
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
      LoadUploadTestingModule.with(new FakeSystemAdapter(), tasks),
    ],
    overrides: [
      { provide: SERVER_API_PORT, useValue: api },
      ...withoutComputerName(),
    ],
  });
  await module.init();
  const uploads = module.get(LoadUploadService);
  const server = module.get(ServerService);
  const preferences = module.get(PreferenceService);
  const settle = () => uploads.handle();
  let orgId = "";
  return {
    module,
    logger,
    clock,
    db: module.get(LOAD_DB),
    api,
    server,
    preferences,
    uploads,
    sharing: module.get(LoadSharingService),
    orgId: () => orgId,
    check: () => server.check(orgId),
    membership: () => server.membership(orgId),
    addTasks: (added) => {
      tasks.add(added);
    },
    connect: async () => {
      ({ orgId } = await server.connect({
        server: "https://verdikt.northwind.dev",
        email: ACCOUNTS[0].email,
        password: ACCOUNTS[0].password,
      }));
      await server.check(orgId);
      tasks.connectTo(orgId);
      const membership = await server.membership(orgId);
      if (membership !== null) {
        await preferences.attachOrganisation({
          orgId,
          owner: membership.memberId,
        });
      }
    },
    share: async (since) => {
      const membership = await server.membership(orgId);
      await preferences.set(
        "loadSharing",
        membership === null ? null : { ...membership, since },
      );
    },
    settle,
  };
}
