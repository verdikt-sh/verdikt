import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { CoreOrganisationPluginModule } from "@repo/core/modules/organisation-plugin/organisation-plugin.module";
import { InMemorySkillDiskAdapter } from "@repo/core/modules/skill/adapters/skill-disk/in-memory-skill-disk.adapter";
import { NodeSkillDiskAdapter } from "@repo/core/modules/skill/adapters/skill-disk/node-skill-disk.adapter";
import {
  SKILL_DISK_PORT,
  type SkillDiskPort,
} from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import { SkillCatalogDomainService } from "@repo/core/modules/skill/domain/services/skill-catalog/skill-catalog.domain-service";
import { ListSkillsQueryHandler } from "@repo/core/modules/skill/queries/list-skills/list-skills.query-handler";
import { SkillService } from "@repo/core/modules/skill/skill.service";

@Module({
  imports: [CoreOrganisationPluginModule],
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
    SkillCatalogDomainService,
    SkillService,
    ListSkillsQueryHandler,
  ],
  exports: [SkillService],
})
export class CoreSkillModule {}
