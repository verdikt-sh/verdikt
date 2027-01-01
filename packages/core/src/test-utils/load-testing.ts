import { type DynamicModule, Module } from "@nestjs/common";
import { CqrsModule, EventBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import type { FakeClockAdapter } from "@repo/core/modules/clock/adapters/clock/fake-clock.adapter";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import {
  type FlowRunView,
  FlowService,
  type SessionPlayView,
} from "@repo/core/modules/flow/flow.service";
import {
  GitService,
  type GitWorktreeEntry,
} from "@repo/core/modules/git/git.service";
import { CONTAINER_PORT } from "@repo/core/modules/load/adapters/container/container.port";
import { FakeContainerAdapter } from "@repo/core/modules/load/adapters/container/fake-container.adapter";
import { FakeProcessUsageAdapter } from "@repo/core/modules/load/adapters/process-usage/fake-process-usage.adapter";
import { PROCESS_USAGE_PORT } from "@repo/core/modules/load/adapters/process-usage/process-usage.port";
import {
  LOAD_DB,
  type LoadDb,
} from "@repo/core/modules/load/database/load.tables";
import type { LoadContext } from "@repo/core/modules/load/domain/services/load-group/load-group.domain-service";
import type {
  LoadRetention,
  LoadTimings,
} from "@repo/core/modules/load/load.config";
import { loadProviders } from "@repo/core/modules/load/load.module";
import { LoadAnnotationService } from "@repo/core/modules/load/services/load-annotation/load-annotation.service";
import { LoadContextService } from "@repo/core/modules/load/services/load-context/load-context.service";
import { LoadHistoryService } from "@repo/core/modules/load/services/load-history/load-history.service";
import { LoadSamplerService } from "@repo/core/modules/load/services/load-sampler/load-sampler.service";
import { UnsentLoadService } from "@repo/core/modules/load/services/unsent-load/unsent-load.service";
import type { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import {
  ProcessService,
  type ProcessSnapshot,
} from "@repo/core/modules/process/process.service";
import { FakeSystemAdapter } from "@repo/core/modules/system/adapters/system/fake-system.adapter";
import { SystemService } from "@repo/core/modules/system/system.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";

export const LOAD_APP_ROOT = 100;

export class FakeSnapshots {
  public current: ProcessSnapshot = { rows: [], owned: [] };
  public reads = 0;
  private gate: Promise<void> | null = null;

  public hold(): () => void {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    this.gate = promise;
    return () => {
      this.gate = null;
      resolve(undefined);
    };
  }

  public async snapshot(): Promise<ProcessSnapshot> {
    this.reads += 1;
    await this.gate;
    return this.current;
  }
}

export class FakeLoadContext {
  public current: LoadContext = {
    tasks: [],
    sessionTask: new Map(),
    lanes: [],
    appRootPid: LOAD_APP_ROOT,
  };

  public refreshes = 0;
  private failure: Error | null = null;

  public failWith(failure: Error | null): void {
    this.failure = failure;
  }

  public currentContext(): Promise<LoadContext> {
    return this.failure === null
      ? Promise.resolve(this.current)
      : Promise.reject(this.failure);
  }

  public refresh(): Promise<LoadContext> {
    this.refreshes += 1;
    return Promise.resolve(this.current);
  }
}

export class FakeLoadSources {
  public readonly heads = new Map<string, string>();
  public readonly flows = new Map<string, FlowRunView>();
  public readonly listed = new Map<string, GitWorktreeEntry[]>();
  public readonly asked: string[] = [];
  public readonly playsAsked: string[][] = [];

  public head(path: string): Promise<string | null> {
    this.asked.push(`head ${path}`);
    return Promise.resolve(this.heads.get(path) ?? null);
  }

  public worktrees(root: string): Promise<GitWorktreeEntry[] | null> {
    this.asked.push(`worktrees ${root}`);
    return Promise.resolve(this.listed.get(root) ?? null);
  }

  public playsOf(
    sessionIds: readonly string[],
  ): Promise<Map<string, SessionPlayView>> {
    this.playsAsked.push([...sessionIds]);
    return Promise.resolve(
      new Map(
        sessionIds.flatMap((sessionId): [string, SessionPlayView][] => {
          const run = this.flows.get(sessionId);
          const step = run?.steps[run.stepIndex];
          return run === undefined
            ? []
            : [
                [
                  sessionId,
                  {
                    flowName: run.flowName,
                    flowPersonal: false,
                    skill: step?.kind === "skill" ? step.skill : null,
                    skillPersonal:
                      step?.kind === "skill" &&
                      step.version?.level === "personal",
                    done: run.done,
                    next: run.next,
                  },
                ],
              ];
        }),
      ),
    );
  }
}

export class FakeLoadStorage {
  public days: number | null = 90;
  public unsentFrom: Date | null = null;

  public loadDays(): Promise<number | null> {
    return Promise.resolve(this.days);
  }

  public oldestHour(): Promise<Date | null> {
    return Promise.resolve(this.unsentFrom);
  }
}

export interface LoadBed {
  module: TestingModule;
  logger: FakeLoggerAdapter;
  clock: FakeClockAdapter;
  usage: FakeProcessUsageAdapter;
  containers: FakeContainerAdapter;
  sources: FakeLoadSources;
  system: FakeSystemAdapter;
  snapshots: FakeSnapshots;
  context: FakeLoadContext;
  storage: FakeLoadStorage;
  sampler: LoadSamplerService;
  history: LoadHistoryService;
  annotations: LoadAnnotationService;
  events: EventBus;
  db: LoadDb;
}

@Module({})
class LoadTestingModule {
  public static with(options: {
    timings?: Partial<LoadTimings>;
    retention?: Partial<LoadRetention>;
    snapshots: FakeSnapshots;
    sources: FakeLoadSources;
    system: FakeSystemAdapter;
    storage: FakeLoadStorage;
  }): DynamicModule {
    return {
      module: LoadTestingModule,
      imports: [CqrsModule.forRoot()],
      providers: [
        ...loadProviders(options),
        { provide: ProcessService, useValue: options.snapshots },
        { provide: GitService, useValue: options.sources },
        { provide: DeviceStorageService, useValue: options.storage },
        { provide: UnsentLoadService, useValue: options.storage },
        { provide: FlowService, useValue: options.sources },
        { provide: SystemService, useValue: new SystemService(options.system) },
      ],
    };
  }
}

export async function bootLoad(
  options: {
    timings?: Partial<LoadTimings>;
    retention?: Partial<LoadRetention>;
    env?: Record<string, string>;
  } = {},
): Promise<LoadBed> {
  const usage = new FakeProcessUsageAdapter();
  const containers = new FakeContainerAdapter();
  const sources = new FakeLoadSources();
  const system = new FakeSystemAdapter();
  const snapshots = new FakeSnapshots();
  const context = new FakeLoadContext();
  const storage = new FakeLoadStorage();
  const { module, clock, logger } = await createCoreTestingModule({
    dialect: new InMemoryDatabaseDialectAdapter(),
    migrations: sqliteMigrations,
    ...(options.env === undefined ? {} : { env: options.env }),
    imports: [
      LoadTestingModule.with({
        ...options,
        snapshots,
        sources,
        system,
        storage,
      }),
    ],
    overrides: [
      { provide: PROCESS_USAGE_PORT, useValue: usage },
      { provide: CONTAINER_PORT, useValue: containers },
      {
        provide: LoadContextService,
        useValue: {
          current: () => context.currentContext(),
          refresh: () => context.refresh(),
        },
      },
    ],
  });
  return {
    module,
    logger,
    clock,
    usage,
    containers,
    sources,
    system,
    snapshots,
    context,
    storage,
    sampler: module.get(LoadSamplerService),
    history: module.get(LoadHistoryService),
    annotations: module.get(LoadAnnotationService),
    events: module.get(EventBus),
    db: module.get(LOAD_DB),
  };
}
