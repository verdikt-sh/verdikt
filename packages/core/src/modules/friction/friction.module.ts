import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CoreFlowSecretModule } from "@repo/core/modules/flow-secret/flow-secret.module";
import { FileFrictionLogAdapter } from "@repo/core/modules/friction/adapters/friction-log/file-friction-log.adapter";
import {
  FRICTION_LOG_PORT,
  type FrictionLogPort,
} from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import { InMemoryFrictionLogAdapter } from "@repo/core/modules/friction/adapters/friction-log/in-memory-friction-log.adapter";
import { FrictionReportMapper } from "@repo/core/modules/friction/adapters/friction-report/friction-report.mapper";
import { FrictionUploadRepository } from "@repo/core/modules/friction/database/friction-upload/friction-upload.repository";
import { FRICTION_UPLOAD_REPOSITORY } from "@repo/core/modules/friction/database/friction-upload/friction-upload.repository.port";
import { FRICTION_DB } from "@repo/core/modules/friction/database/friction.tables";
import { FrictionBatchDomainService } from "@repo/core/modules/friction/domain/services/friction-batch/friction-batch.domain-service";
import { FrictionService } from "@repo/core/modules/friction/friction.service";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";

@Module({
  imports: [CoreDeviceStorageModule, CoreFlowSecretModule, CoreTaskModule],
  providers: [
    CoreDatabaseModule.provideTables(FRICTION_DB),
    { provide: FRICTION_UPLOAD_REPOSITORY, useClass: FrictionUploadRepository },
    {
      provide: FRICTION_LOG_PORT,
      useFactory: (config: CoreConfigService): FrictionLogPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryFrictionLogAdapter()
          : new FileFrictionLogAdapter({
              path: config.dataPath("frictions.jsonl"),
            }),
      inject: [CoreConfigService],
    },
    FrictionBatchDomainService,
    FrictionReportMapper,
    FrictionService,
  ],
  exports: [FrictionService],
})
export class CoreFrictionModule {}
