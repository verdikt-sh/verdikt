import { dirname, join } from "node:path";

import { Module } from "@nestjs/common";
import {
  CODEX_PORT,
  type CodexPort,
} from "@repo/core/modules/codex/adapters/codex/codex.port";
import { FakeCodexAdapter } from "@repo/core/modules/codex/adapters/codex/fake-codex.adapter";
import { NodeCodexAdapter } from "@repo/core/modules/codex/adapters/codex/node-codex.adapter";
import { CodexService } from "@repo/core/modules/codex/codex.service";
import { CodexStartDomainService } from "@repo/core/modules/codex/domain/services/codex-start/codex-start.domain-service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { ProcessService } from "@repo/core/modules/process/process.service";

const FILES_FOLDER = "codex-sessions";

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
    CodexStartDomainService,
    CodexService,
  ],
  exports: [CodexService],
})
export class CoreCodexModule {}
