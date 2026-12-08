import { type DynamicModule, Module, type Provider } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import { CoreGitModule } from "@repo/core/modules/git/git.module";
import {
  CONTAINER_PORT,
  type ContainerPort,
} from "@repo/core/modules/load/adapters/container/container.port";
import { DockerEngineContainerAdapter } from "@repo/core/modules/load/adapters/container/docker-engine-container.adapter";
import { FakeContainerAdapter } from "@repo/core/modules/load/adapters/container/fake-container.adapter";
import { FakeProcessUsageAdapter } from "@repo/core/modules/load/adapters/process-usage/fake-process-usage.adapter";
import { NodeProcessUsageAdapter } from "@repo/core/modules/load/adapters/process-usage/node-process-usage.adapter";
import {
  PROCESS_USAGE_PORT,
  type ProcessUsagePort,
} from "@repo/core/modules/load/adapters/process-usage/process-usage.port";
import { LOAD_DB } from "@repo/core/modules/load/database/load.tables";
import { LoadGroupDomainService } from "@repo/core/modules/load/domain/services/load-group/load-group.domain-service";
import { LoadSummaryDomainService } from "@repo/core/modules/load/domain/services/load-summary/load-summary.domain-service";
import { LoadUploadDomainService } from "@repo/core/modules/load/domain/services/load-upload/load-upload.domain-service";
import {
  DEFAULT_LOAD_RETENTION,
  DEFAULT_LOAD_TIMINGS,
  LOAD_RETENTION,
  LOAD_TIMINGS,
  type LoadRetention,
  type LoadTimings,
} from "@repo/core/modules/load/load.config";
import { LoadAnnotationService } from "@repo/core/modules/load/services/load-annotation/load-annotation.service";
import { LoadContextService } from "@repo/core/modules/load/services/load-context/load-context.service";
import { LoadHistoryService } from "@repo/core/modules/load/services/load-history/load-history.service";
import { LoadSamplerService } from "@repo/core/modules/load/services/load-sampler/load-sampler.service";
import { LoadUploadService } from "@repo/core/modules/load/services/load-upload/load-upload.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { CorePortModule } from "@repo/core/modules/port/port.module";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

export interface LoadModuleOptions {
  timings?: Partial<LoadTimings>;
  retention?: Partial<LoadRetention>;
}

export function loadProviders({
  timings,
  retention,
}: LoadModuleOptions): Provider[] {
  return [
    CoreDatabaseModule.provideTables(LOAD_DB),
    {
      provide: PROCESS_USAGE_PORT,
      useFactory: (
        config: CoreConfigService,
        logger: LoggingService,
        processes: ProcessService,
      ): ProcessUsagePort =>
        config.getAdapterMode() === "fake"
          ? new FakeProcessUsageAdapter()
          : new NodeProcessUsageAdapter({
              platform: config.getHostPlatform(),
              logger,
              processes,
            }),
      inject: [CoreConfigService, LoggingService, ProcessService],
    },
    {
      provide: CONTAINER_PORT,
      useFactory: (config: CoreConfigService): ContainerPort =>
        config.getAdapterMode() === "fake"
          ? new FakeContainerAdapter()
          : new DockerEngineContainerAdapter(),
      inject: [CoreConfigService],
    },
    {
      provide: LOAD_TIMINGS,
      useValue: { ...DEFAULT_LOAD_TIMINGS, ...timings },
    },
    {
      provide: LOAD_RETENTION,
      useValue: { ...DEFAULT_LOAD_RETENTION, ...retention },
    },
    LoadGroupDomainService,
    LoadSummaryDomainService,
    LoadContextService,
    LoadAnnotationService,
    LoadSamplerService,
    LoadHistoryService,
  ];
}

@Module({})
export class CoreLoadModule {
  public static forRoot(options: LoadModuleOptions = {}): DynamicModule {
    return {
      module: CoreLoadModule,
      imports: [
        CoreTaskModule,
        CoreWorktreeModule,
        CoreSessionModule,
        CorePortModule,
        CoreGitModule,
        CoreFlowModule,
        CorePreferenceModule,
      ],
      providers: [
        ...loadProviders(options),
        LoadUploadDomainService,
        LoadUploadService,
      ],
    };
  }
}
