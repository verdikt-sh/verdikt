import { dirname, join } from "node:path";

import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FakeGrokAdapter } from "@repo/core/modules/grok/adapters/grok/fake-grok.adapter";
import {
  GROK_PORT,
  type GrokPort,
} from "@repo/core/modules/grok/adapters/grok/grok.port";
import { NodeGrokAdapter } from "@repo/core/modules/grok/adapters/grok/node-grok.adapter";
import { FakeGrokTokenSourceAdapter } from "@repo/core/modules/grok/adapters/token-source/fake-grok-token-source.adapter";
import { GrokTokenSourceAdapter } from "@repo/core/modules/grok/adapters/token-source/grok-token-source.adapter";
import {
  GROK_TOKEN_SOURCE,
  type GrokTokenSourcePort,
} from "@repo/core/modules/grok/adapters/token-source/grok-token-source.port";
import { GrokStartDomainService } from "@repo/core/modules/grok/domain/services/grok-start/grok-start.domain-service";
import { GrokService } from "@repo/core/modules/grok/grok.service";
import { GrokConversationService } from "@repo/core/modules/grok/services/grok-conversation/grok-conversation.service";
import { GrokHomeService } from "@repo/core/modules/grok/services/grok-home/grok-home.service";
import { GrokInstallationService } from "@repo/core/modules/grok/services/grok-installation/grok-installation.service";
import { GrokLaunchService } from "@repo/core/modules/grok/services/grok-launch/grok-launch.service";
import { GrokPrintService } from "@repo/core/modules/grok/services/grok-print/grok-print.service";
import { GrokReportService } from "@repo/core/modules/grok/services/grok-report/grok-report.service";
import { GrokStepService } from "@repo/core/modules/grok/services/grok-step/grok-step.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const PLUGIN_FOLDER = "grok-plugin";
const PRINT_FOLDER = "grok-print";

@Module({
  providers: [
    {
      provide: GROK_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
        shell: ShellEnvironmentService,
        logging: LoggingService,
      ): GrokPort =>
        config.getAdapterMode() === "fake"
          ? new FakeGrokAdapter()
          : new NodeGrokAdapter({
              pluginFolder: join(
                dirname(config.getSqlitePath()),
                PLUGIN_FOLDER,
              ),
              printFolder: join(dirname(config.getSqlitePath()), PRINT_FOLDER),
              processes,
              shell,
              logger: logging.child({ context: "grok" }),
            }),
      inject: [
        CoreConfigService,
        ProcessService,
        ShellEnvironmentService,
        LoggingService,
      ],
    },
    {
      provide: GROK_TOKEN_SOURCE,
      useFactory: (
        config: CoreConfigService,
        shell: ShellEnvironmentService,
        home: GrokHomeService,
      ): GrokTokenSourcePort =>
        config.getAdapterMode() === "fake"
          ? new FakeGrokTokenSourceAdapter()
          : new GrokTokenSourceAdapter(shell, home),
      inject: [CoreConfigService, ShellEnvironmentService, GrokHomeService],
    },
    GrokStartDomainService,
    GrokHomeService,
    GrokInstallationService,
    GrokLaunchService,
    GrokReportService,
    GrokConversationService,
    GrokPrintService,
    GrokStepService,
    GrokService,
  ],
  exports: [GrokService],
})
export class CoreGrokModule {}
