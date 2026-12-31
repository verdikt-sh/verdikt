import { dirname, join } from "node:path";

import { Module } from "@nestjs/common";
import type { AgentTokenSource } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  CODEX_CLI_PORT,
  type CodexCliPort,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";
import { FakeCodexCliAdapter } from "@repo/core/modules/codex/adapters/codex-cli/fake-codex-cli.adapter";
import { NodeCodexCliAdapter } from "@repo/core/modules/codex/adapters/codex-cli/node-codex-cli.adapter";
import {
  CODEX_PORT,
  type CodexPort,
} from "@repo/core/modules/codex/adapters/codex/codex.port";
import { FakeCodexAdapter } from "@repo/core/modules/codex/adapters/codex/fake-codex.adapter";
import { NodeCodexAdapter } from "@repo/core/modules/codex/adapters/codex/node-codex.adapter";
import { CodexTokenSourceAdapter } from "@repo/core/modules/codex/adapters/token-source/codex-token-source.adapter";
import { CODEX_TOKEN_SOURCE } from "@repo/core/modules/codex/adapters/token-source/codex-token-source.port";
import { FakeCodexTokenSourceAdapter } from "@repo/core/modules/codex/adapters/token-source/fake-codex-token-source.adapter";
import { CodexService } from "@repo/core/modules/codex/codex.service";
import { CodexSandboxDomainService } from "@repo/core/modules/codex/domain/services/codex-sandbox/codex-sandbox.domain-service";
import { CodexShellEnvironmentDomainService } from "@repo/core/modules/codex/domain/services/codex-shell-environment/codex-shell-environment.domain-service";
import { CodexSpeedDomainService } from "@repo/core/modules/codex/domain/services/codex-speed/codex-speed.domain-service";
import { CodexStartDomainService } from "@repo/core/modules/codex/domain/services/codex-start/codex-start.domain-service";
import { CodexConversationService } from "@repo/core/modules/codex/services/codex-conversation/codex-conversation.service";
import { CodexHomeService } from "@repo/core/modules/codex/services/codex-home/codex-home.service";
import { CodexInstallationService } from "@repo/core/modules/codex/services/codex-installation/codex-installation.service";
import { CodexLaunchService } from "@repo/core/modules/codex/services/codex-launch/codex-launch.service";
import { CodexPrintService } from "@repo/core/modules/codex/services/codex-print/codex-print.service";
import { CodexReportService } from "@repo/core/modules/codex/services/codex-report/codex-report.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const FILES_FOLDER = "codex-sessions";
const HOME_FOLDER = "codex-home";
const PRINT_FOLDER = "codex-print";

@Module({
  providers: [
    {
      provide: CODEX_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
      ): CodexPort =>
        config.getAdapterMode() === "fake"
          ? new FakeCodexAdapter()
          : new NodeCodexAdapter(processes, {
              folder: join(dirname(config.getSqlitePath()), FILES_FOLDER),
            }),
      inject: [CoreConfigService, ProcessService],
    },
    {
      provide: CODEX_CLI_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
        shell: ShellEnvironmentService,
        logging: LoggingService,
      ): CodexCliPort =>
        config.getAdapterMode() === "fake"
          ? new FakeCodexCliAdapter()
          : new NodeCodexCliAdapter({
              home: join(dirname(config.getSqlitePath()), HOME_FOLDER),
              printFolder: join(dirname(config.getSqlitePath()), PRINT_FOLDER),
              processes,
              shell,
              logger: logging.child({ context: "codex" }),
            }),
      inject: [
        CoreConfigService,
        ProcessService,
        ShellEnvironmentService,
        LoggingService,
      ],
    },
    {
      provide: CODEX_TOKEN_SOURCE,
      useFactory: (config: CoreConfigService): AgentTokenSource =>
        config.getAdapterMode() === "fake"
          ? new FakeCodexTokenSourceAdapter()
          : new CodexTokenSourceAdapter(),
      inject: [CoreConfigService],
    },
    CodexStartDomainService,
    CodexSpeedDomainService,
    CodexSandboxDomainService,
    CodexShellEnvironmentDomainService,
    CodexHomeService,
    CodexInstallationService,
    CodexLaunchService,
    CodexReportService,
    CodexConversationService,
    CodexPrintService,
    CodexService,
  ],
  exports: [CodexService],
})
export class CoreCodexModule {}
