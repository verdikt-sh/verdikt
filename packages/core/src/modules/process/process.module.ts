import { dirname, join } from "node:path";

import { type DynamicModule, Global, Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FileProcessRegistryAdapter } from "@repo/core/modules/process/adapters/process-registry/file-process-registry.adapter";
import { InMemoryProcessRegistryAdapter } from "@repo/core/modules/process/adapters/process-registry/in-memory-process-registry.adapter";
import {
  PROCESS_REGISTRY_PORT,
  type ProcessRegistryPort,
} from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import { FakeProcessAdapter } from "@repo/core/modules/process/adapters/process/fake-process.adapter";
import { NodeProcessAdapter } from "@repo/core/modules/process/adapters/process/node-process.adapter";
import {
  PROCESS_PORT,
  type ProcessPort,
} from "@repo/core/modules/process/adapters/process/process.port";
import { FakeWatchdogAdapter } from "@repo/core/modules/process/adapters/watchdog/fake-watchdog.adapter";
import { NodeWatchdogAdapter } from "@repo/core/modules/process/adapters/watchdog/node-watchdog.adapter";
import {
  WATCHDOG_PORT,
  type WatchdogPort,
} from "@repo/core/modules/process/adapters/watchdog/watchdog.port";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { ProcessCleanupService } from "@repo/core/modules/process/services/process-cleanup/process-cleanup.service";
import {
  DEFAULT_PROCESS_TIMINGS,
  PROCESS_TIMINGS,
} from "@repo/core/modules/process/services/process-launch/process-launch.config";
import { ProcessLaunchService } from "@repo/core/modules/process/services/process-launch/process-launch.service";
import { ProcessLeftoverService } from "@repo/core/modules/process/services/process-leftover/process-leftover.service";
import { ProcessReaperService } from "@repo/core/modules/process/services/process-reaper/process-reaper.service";
import { ProcessScanService } from "@repo/core/modules/process/services/process-scan/process-scan.service";
import { ProcessWatchdogService } from "@repo/core/modules/process/services/process-watchdog/process-watchdog.service";
import { CoreShellEnvironmentModule } from "@repo/core/modules/shell-environment/shell-environment.module";

export interface ProcessModuleOptions {
  watchdogArgs: string[];
  timings?: Partial<typeof DEFAULT_PROCESS_TIMINGS>;
}

function createProcessAdapter(
  config: CoreConfigService,
  logger: LoggingService,
): ProcessPort {
  return config.getAdapterMode() === "fake"
    ? new FakeProcessAdapter()
    : new NodeProcessAdapter(logger, config.getHostPlatform());
}

function createRegistryAdapter(config: CoreConfigService): ProcessRegistryPort {
  return config.getAdapterMode() === "fake"
    ? new InMemoryProcessRegistryAdapter()
    : new FileProcessRegistryAdapter(
        join(dirname(config.getSqlitePath()), "processes.json"),
      );
}

function createWatchdogAdapter(
  config: CoreConfigService,
  args: string[],
): WatchdogPort {
  return config.getAdapterMode() === "fake"
    ? new FakeWatchdogAdapter()
    : new NodeWatchdogAdapter({
        args,
        logFile: join(dirname(config.getSqlitePath()), "logs", "watchdog.log"),
      });
}

@Global()
@Module({})
export class CoreProcessModule {
  public static forRoot({
    watchdogArgs,
    timings,
  }: ProcessModuleOptions): DynamicModule {
    return {
      module: CoreProcessModule,
      imports: [CoreShellEnvironmentModule],
      providers: [
        {
          provide: PROCESS_PORT,
          useFactory: createProcessAdapter,
          inject: [CoreConfigService, LoggingService],
        },
        {
          provide: PROCESS_REGISTRY_PORT,
          useFactory: createRegistryAdapter,
          inject: [CoreConfigService],
        },
        {
          provide: WATCHDOG_PORT,
          useFactory: (config: CoreConfigService) =>
            createWatchdogAdapter(config, watchdogArgs),
          inject: [CoreConfigService],
        },
        {
          provide: PROCESS_TIMINGS,
          useValue: { ...DEFAULT_PROCESS_TIMINGS, ...timings },
        },
        ProcessReaperService,
        ProcessScanService,
        ProcessCleanupService,
        ProcessLaunchService,
        ProcessLeftoverService,
        ProcessWatchdogService,
        ProcessService,
      ],
      exports: [ProcessService],
    };
  }
}
