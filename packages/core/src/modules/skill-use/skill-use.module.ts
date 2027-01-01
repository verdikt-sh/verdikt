import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { InMemorySkillUseFileAdapter } from "@repo/core/modules/skill-use/adapters/skill-use-file/in-memory-skill-use-file.adapter";
import { NodeSkillUseFileAdapter } from "@repo/core/modules/skill-use/adapters/skill-use-file/node-skill-use-file.adapter";
import {
  SKILL_USE_FILE_PORT,
  type SkillUseFilePort,
} from "@repo/core/modules/skill-use/adapters/skill-use-file/skill-use-file.port";
import { SkillUseUploadRepository } from "@repo/core/modules/skill-use/database/skill-use-upload/skill-use-upload.repository";
import { SKILL_USE_UPLOAD_REPOSITORY } from "@repo/core/modules/skill-use/database/skill-use-upload/skill-use-upload.repository.port";
import { SKILL_USE_DB } from "@repo/core/modules/skill-use/database/skill-use.tables";
import { SkillUseLineDomainService } from "@repo/core/modules/skill-use/domain/services/skill-use-line/skill-use-line.domain-service";
import { SkillUseSharingDomainService } from "@repo/core/modules/skill-use/domain/services/skill-use-sharing/skill-use-sharing.domain-service";
import { SkillUseBatchService } from "@repo/core/modules/skill-use/services/skill-use-batch/skill-use-batch.service";
import { SkillUseUploadService } from "@repo/core/modules/skill-use/services/skill-use-upload/skill-use-upload.service";
import { SkillUseService } from "@repo/core/modules/skill-use/services/skill-use/skill-use.service";
import { CoreSkillModule } from "@repo/core/modules/skill/skill.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

export const SKILL_USE_FILE_NAME = "skill-uses.jsonl";

@Module({
  imports: [
    CoreDeviceStorageModule,
    CorePreferenceModule,
    CoreTaskModule,
    CoreWorktreeModule,
    CoreSkillModule,
    CoreFlowModule,
  ],
  providers: [
    {
      provide: SKILL_USE_FILE_PORT,
      useFactory: (config: CoreConfigService): SkillUseFilePort =>
        config.getAdapterMode() === "fake"
          ? new InMemorySkillUseFileAdapter()
          : new NodeSkillUseFileAdapter(config.dataPath(SKILL_USE_FILE_NAME)),
      inject: [CoreConfigService],
    },
    CoreDatabaseModule.provideTables(SKILL_USE_DB),
    {
      provide: SKILL_USE_UPLOAD_REPOSITORY,
      useClass: SkillUseUploadRepository,
    },
    SkillUseLineDomainService,
    SkillUseSharingDomainService,
    SkillUseBatchService,
    SkillUseService,
    SkillUseUploadService,
  ],
})
export class CoreSkillUseModule {}
