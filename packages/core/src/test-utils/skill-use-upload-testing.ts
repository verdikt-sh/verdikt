import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Module } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { InMemoryStoredFilesAdapter } from "@repo/core/modules/device-storage/adapters/stored-files/in-memory-stored-files.adapter";
import { STORED_FILES_PORT } from "@repo/core/modules/device-storage/adapters/stored-files/stored-files.port";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import type { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import type { Unidentified } from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import { FakeSkillUseShelf } from "@repo/core/modules/server/adapters/server-api/fake-skill-use-shelf.fixture";
import {
  SERVER_API_PORT,
  type SessionKey,
  type SharedSkillUse,
  type SkillUsesAnswer,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { skillUsesByFit } from "@repo/core/modules/server/adapters/server-api/server-skill-use.mapper";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { InMemorySkillUseFileAdapter } from "@repo/core/modules/skill-use/adapters/skill-use-file/in-memory-skill-use-file.adapter";
import { SKILL_USE_FILE_PORT } from "@repo/core/modules/skill-use/adapters/skill-use-file/skill-use-file.port";
import { SkillUseUploadRepository } from "@repo/core/modules/skill-use/database/skill-use-upload/skill-use-upload.repository";
import {
  SKILL_USE_UPLOAD_REPOSITORY,
  type SkillUseUploadRepositoryPort,
} from "@repo/core/modules/skill-use/database/skill-use-upload/skill-use-upload.repository.port";
import { SKILL_USE_DB } from "@repo/core/modules/skill-use/database/skill-use.tables";
import { SkillUseLineDomainService } from "@repo/core/modules/skill-use/domain/services/skill-use-line/skill-use-line.domain-service";
import { SkillUseSharingDomainService } from "@repo/core/modules/skill-use/domain/services/skill-use-sharing/skill-use-sharing.domain-service";
import { SkillUseBatchService } from "@repo/core/modules/skill-use/services/skill-use-batch/skill-use-batch.service";
import { SkillUseUploadService } from "@repo/core/modules/skill-use/services/skill-use-upload/skill-use-upload.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  RecordingServer,
  withoutComputerName,
} from "@repo/core/test-utils/server-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import type { SharedFlowStepStart } from "@repo/server-contract/shared-flow-step-start";

const SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  features: ["skill-uses"],
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "member" },
  ],
};

export type SkillUseScript = Partial<FakeServerScriptInput>;

export async function writeSkillUseScript(
  directory: string,
  changes: SkillUseScript = {},
): Promise<void> {
  await writeFile(
    join(directory, "test-server.json"),
    JSON.stringify({ ...SCRIPT, ...changes }),
  );
}

interface SkillUseSwitches {
  readonly batches: SharedSkillUse[][];
  readonly startBatches: SharedFlowStepStart[][];
  readonly refusedIds: Set<string>;
  failing: boolean;
  sessionEnded: boolean;
  refusing: boolean;
  refusingStarts: boolean;
  broken: Error | null;
}

const REFUSED: SkillUsesAnswer = {
  ok: false,
  failure: "refused",
  reason: "invalid",
};

class RecordingSkillUseShelf extends FakeSkillUseShelf {
  public constructor(
    member: (session: SessionKey) => Promise<Granted | Unidentified>,
    private readonly switches: SkillUseSwitches,
  ) {
    super(member);
  }

  public override append(
    session: SessionKey,
    uses: readonly SharedSkillUse[],
  ): Promise<SkillUsesAnswer> {
    const { unfit } = skillUsesByFit(uses);
    this.switches.batches.push(uses.filter(({ id }) => !unfit.includes(id)));
    if (this.switches.broken !== null) {
      return Promise.reject(this.switches.broken);
    }
    if (this.switches.sessionEnded) {
      return Promise.resolve({ ok: false, failure: "unauthorized" });
    }
    if (this.switches.failing) {
      return Promise.resolve({ ok: false, failure: "unreachable" });
    }
    return this.switches.refusing || this.refuses(uses)
      ? Promise.resolve(REFUSED)
      : super.append(session, uses);
  }

  public override appendFlowStepStarts(
    session: SessionKey,
    starts: readonly SharedFlowStepStart[],
  ): Promise<SkillUsesAnswer> {
    this.switches.startBatches.push([...starts]);
    return this.switches.refusingStarts || this.refuses(starts)
      ? Promise.resolve(REFUSED)
      : super.appendFlowStepStarts(session, starts);
  }

  private refuses(lines: readonly { id: string }[]): boolean {
    return lines.some(({ id }) => this.switches.refusedIds.has(id));
  }
}

export class SkillUseServer
  extends RecordingServer
  implements SkillUseSwitches
{
  public readonly batches: SharedSkillUse[][] = [];
  public readonly startBatches: SharedFlowStepStart[][] = [];
  public readonly refusedIds = new Set<string>();
  public failing = false;
  public sessionEnded = false;
  public refusing = false;
  public refusingStarts = false;
  public broken: Error | null = null;
  public override readonly skillUses = new RecordingSkillUseShelf(
    (session) => this.member(session),
    this,
  );
}

export class KnownTasks {
  public readonly orgs = new Map<string, string>();

  public readonly deleted = new Set<string>();

  public lastOrgIdsOf(
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    return Promise.resolve(
      new Map([...this.orgs].filter(([taskId]) => taskIds.includes(taskId))),
    );
  }

  public ownershipOf(
    taskId: string,
  ): Promise<{ orgId: string; owner: string } | null> {
    const orgId = this.deleted.has(taskId) ? undefined : this.orgs.get(taskId);
    return Promise.resolve(
      orgId === undefined ? null : { orgId, owner: "alex" },
    );
  }
}

export class AttachedSync {
  public orgId: string | null = null;

  public isAttached(orgId: string): Promise<boolean> {
    return Promise.resolve(this.orgId === orgId);
  }
}

export interface SkillUseUploadBed {
  module: TestingModule;
  api: SkillUseServer;
  file: InMemorySkillUseFileAdapter;
  tasks: KnownTasks;
  sync: AttachedSync;
  repository: SkillUseUploadRepositoryPort;
  logger: FakeLoggerAdapter;
}

export async function bootSkillUseUploads(
  directory: string,
): Promise<SkillUseUploadBed> {
  const scriptFile = join(directory, "test-server.json");
  const api = new SkillUseServer(scriptFile);
  const file = new InMemorySkillUseFileAdapter();
  const tasks = new KnownTasks();
  const sync = new AttachedSync();

  @Module({
    imports: [CoreDeviceStorageModule],
    providers: [
      CoreDatabaseModule.provideTables(SKILL_USE_DB),
      {
        provide: SKILL_USE_UPLOAD_REPOSITORY,
        useClass: SkillUseUploadRepository,
      },
      { provide: SKILL_USE_FILE_PORT, useValue: file },
      { provide: TaskService, useValue: tasks },
      { provide: SyncService, useValue: sync },
      SkillUseLineDomainService,
      SkillUseSharingDomainService,
      SkillUseBatchService,
      SkillUseUploadService,
    ],
  })
  class SkillUseUploadFixtureModule {}

  const { module, logger } = await createCoreTestingModule({
    dialect: new SqliteDatabaseDialectAdapter({
      filename: join(directory, "app.db"),
    }),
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
      SkillUseUploadFixtureModule,
    ],
    overrides: [
      { provide: SERVER_API_PORT, useValue: api },
      {
        provide: STORED_FILES_PORT,
        useValue: new InMemoryStoredFilesAdapter(),
      },
      ...withoutComputerName(),
    ],
  });
  await module.init();
  const repository = module.get<symbol, SkillUseUploadRepositoryPort>(
    SKILL_USE_UPLOAD_REPOSITORY,
  );
  return { module, api, file, tasks, sync, repository, logger };
}
