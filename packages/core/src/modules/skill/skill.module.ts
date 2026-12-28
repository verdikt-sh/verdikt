import { dirname, join } from "node:path";

import { Module } from "@nestjs/common";
import { CoreAgentProviderModule } from "@repo/core/modules/agent-provider/agent-provider.module";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  CLAUDE_PLUGINS_PORT,
  type ClaudePluginsPort,
} from "@repo/core/modules/skill/adapters/claude-plugins/claude-plugins.port";
import { InMemoryClaudePluginsAdapter } from "@repo/core/modules/skill/adapters/claude-plugins/in-memory-claude-plugins.adapter";
import { NodeClaudePluginsAdapter } from "@repo/core/modules/skill/adapters/claude-plugins/node-claude-plugins.adapter";
import { InMemoryKeptPluginsAdapter } from "@repo/core/modules/skill/adapters/kept-plugins/in-memory-kept-plugins.adapter";
import {
  KEPT_PLUGINS_PORT,
  type KeptPluginsPort,
} from "@repo/core/modules/skill/adapters/kept-plugins/kept-plugins.port";
import { NodeKeptPluginsAdapter } from "@repo/core/modules/skill/adapters/kept-plugins/node-kept-plugins.adapter";
import { InMemorySkillDiskAdapter } from "@repo/core/modules/skill/adapters/skill-disk/in-memory-skill-disk.adapter";
import { NodeSkillDiskAdapter } from "@repo/core/modules/skill/adapters/skill-disk/node-skill-disk.adapter";
import {
  SKILL_DISK_PORT,
  type SkillDiskPort,
} from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import { InMemorySkillStoreAdapter } from "@repo/core/modules/skill/adapters/skill-store/in-memory-skill-store.adapter";
import { NodeSkillStoreAdapter } from "@repo/core/modules/skill/adapters/skill-store/node-skill-store.adapter";
import {
  SKILL_STORE_PORT,
  type SkillStorePort,
} from "@repo/core/modules/skill/adapters/skill-store/skill-store.port";
import { SkillCatalogDomainService } from "@repo/core/modules/skill/domain/services/skill-catalog/skill-catalog.domain-service";
import { SkillLevelDomainService } from "@repo/core/modules/skill/domain/services/skill-level/skill-level.domain-service";
import { SkillVersionDomainService } from "@repo/core/modules/skill/domain/services/skill-version/skill-version.domain-service";
import { ListSkillsQueryHandler } from "@repo/core/modules/skill/queries/list-skills/list-skills.query-handler";
import { AgentSkillService } from "@repo/core/modules/skill/services/agent-skill/agent-skill.service";
import { KeptSkillService } from "@repo/core/modules/skill/services/kept-skill/kept-skill.service";
import { SkillChangeService } from "@repo/core/modules/skill/services/skill-change/skill-change.service";
import { SkillFilesService } from "@repo/core/modules/skill/services/skill-files/skill-files.service";
import { SkillVersionService } from "@repo/core/modules/skill/services/skill-version/skill-version.service";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [CoreAgentProviderModule, CoreWorktreeModule],
  providers: [
    {
      provide: SKILL_DISK_PORT,
      useFactory: (
        config: CoreConfigService,
        logging: LoggingService,
      ): SkillDiskPort =>
        config.getAdapterMode() === "fake"
          ? new InMemorySkillDiskAdapter()
          : new NodeSkillDiskAdapter(logging.child({ context: "skill" })),
      inject: [CoreConfigService, LoggingService],
    },
    {
      provide: CLAUDE_PLUGINS_PORT,
      useFactory: (
        config: CoreConfigService,
        logging: LoggingService,
      ): ClaudePluginsPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryClaudePluginsAdapter()
          : new NodeClaudePluginsAdapter(logging.child({ context: "skill" })),
      inject: [CoreConfigService, LoggingService],
    },
    {
      provide: SKILL_STORE_PORT,
      useFactory: (config: CoreConfigService): SkillStorePort => {
        if (config.getAdapterMode() === "fake") {
          return new InMemorySkillStoreAdapter();
        }
        const data = dirname(config.getSqlitePath());
        return new NodeSkillStoreAdapter({
          versions: join(data, "skill-versions"),
          plugins: join(data, "run-skills"),
        });
      },
      inject: [CoreConfigService],
    },
    {
      provide: KEPT_PLUGINS_PORT,
      useFactory: (config: CoreConfigService): KeptPluginsPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryKeptPluginsAdapter()
          : new NodeKeptPluginsAdapter(
              join(dirname(config.getSqlitePath()), "organisation-plugins"),
            ),
      inject: [CoreConfigService],
    },
    SkillFilesService,
    KeptSkillService,
    AgentSkillService,
    SkillVersionService,
    SkillChangeService,
    SkillVersionDomainService,
    SkillCatalogDomainService,
    SkillLevelDomainService,
    SkillService,
    ListSkillsQueryHandler,
  ],
  exports: [SkillService],
})
export class CoreSkillModule {}
