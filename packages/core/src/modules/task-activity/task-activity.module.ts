import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { TASK_ACTIVITY_DB } from "@repo/core/modules/task-activity/database/task-activity.tables";
import { TaskActivityRepository } from "@repo/core/modules/task-activity/database/task-activity/task-activity.repository";
import { TASK_ACTIVITY_REPOSITORY } from "@repo/core/modules/task-activity/database/task-activity/task-activity.repository.port";
import { TaskActivityDomainService } from "@repo/core/modules/task-activity/domain/services/task-activity/task-activity.domain-service";
import { MemberTaskActivityService } from "@repo/core/modules/task-activity/services/member-task-activity/member-task-activity.service";
import { TaskActivityOutboxService } from "@repo/core/modules/task-activity/services/task-activity-outbox/task-activity-outbox.service";
import { TaskActivityOwnerService } from "@repo/core/modules/task-activity/services/task-activity-owner/task-activity-owner.service";
import { TaskActivityReadService } from "@repo/core/modules/task-activity/services/task-activity-read/task-activity-read.service";
import { TaskActivityRecorderService } from "@repo/core/modules/task-activity/services/task-activity-recorder/task-activity-recorder.service";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreToolModule } from "@repo/core/modules/tool/tool.module";

@Module({
  imports: [
    CoreDeviceStorageModule,
    CoreFlowModule,
    CoreSessionModule,
    CoreTaskModule,
    CoreToolModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(TASK_ACTIVITY_DB),
    CoreDeviceStorageModule.keepsTables("member-rows", [
      "member_task_activity",
    ]),
    TaskActivityDomainService,
    { provide: TASK_ACTIVITY_REPOSITORY, useClass: TaskActivityRepository },
    TaskActivityOutboxService,
    TaskActivityOwnerService,
    MemberTaskActivityService,
    TaskActivityReadService,
    TaskActivityRecorderService,
    TaskActivityService,
  ],
  exports: [TaskActivityService],
})
export class CoreTaskActivityModule {}
