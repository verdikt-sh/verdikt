import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { SetLabelsCommandHandler } from "@repo/core/modules/label/commands/set-labels/set-labels.command-handler";
import { LabelSetRepository } from "@repo/core/modules/label/database/label-set/label-set.repository";
import { LABEL_SET_REPOSITORY } from "@repo/core/modules/label/database/label-set/label-set.repository.port";
import { LABEL_DB } from "@repo/core/modules/label/database/label.tables";
import { UsedLabelsDomainService } from "@repo/core/modules/label/domain/services/used-labels/used-labels.domain-service";
import { LabelService } from "@repo/core/modules/label/label.service";
import { ListTaskLabelsQueryHandler } from "@repo/core/modules/label/queries/list-task-labels/list-task-labels.query-handler";
import { ListUsedLabelsQueryHandler } from "@repo/core/modules/label/queries/list-used-labels/list-used-labels.query-handler";
import { LabelAccessService } from "@repo/core/modules/label/services/label-access/label-access.service";
import { LabelEditService } from "@repo/core/modules/label/services/label-edit/label-edit.service";
import { LabelOwnerService } from "@repo/core/modules/label/services/label-owner/label-owner.service";
import { LabelReadService } from "@repo/core/modules/label/services/label-read/label-read.service";
import { LabelTaskService } from "@repo/core/modules/label/services/label-task/label-task.service";
import { LabelWatchService } from "@repo/core/modules/label/services/label-watch/label-watch.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreTeamModule } from "@repo/core/modules/team/team.module";

@Module({
  imports: [CorePreferenceModule, CoreTaskModule, CoreTeamModule],
  providers: [
    CoreDatabaseModule.provideTables(LABEL_DB),
    { provide: LABEL_SET_REPOSITORY, useClass: LabelSetRepository },
    UsedLabelsDomainService,
    LabelAccessService,
    LabelTaskService,
    LabelWatchService,
    LabelEditService,
    LabelOwnerService,
    LabelReadService,
    LabelService,
    SetLabelsCommandHandler,
    ListTaskLabelsQueryHandler,
    ListUsedLabelsQueryHandler,
  ],
  exports: [LabelService],
})
export class CoreLabelModule {}
