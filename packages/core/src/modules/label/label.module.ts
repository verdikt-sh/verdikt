import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import { DismissFoundLabelCommandHandler } from "@repo/core/modules/label/commands/dismiss-found-label/dismiss-found-label.command-handler";
import { HideLabelCommandHandler } from "@repo/core/modules/label/commands/hide-label/hide-label.command-handler";
import { RenameLabelCommandHandler } from "@repo/core/modules/label/commands/rename-label/rename-label.command-handler";
import { SetLabelsCommandHandler } from "@repo/core/modules/label/commands/set-labels/set-labels.command-handler";
import { UndoLabelNamesCommandHandler } from "@repo/core/modules/label/commands/undo-label-names/undo-label-names.command-handler";
import { LabelNamesRepository } from "@repo/core/modules/label/database/label-names/label-names.repository";
import { LABEL_NAMES_REPOSITORY } from "@repo/core/modules/label/database/label-names/label-names.repository.port";
import { LabelSetRepository } from "@repo/core/modules/label/database/label-set/label-set.repository";
import { LABEL_SET_REPOSITORY } from "@repo/core/modules/label/database/label-set/label-set.repository.port";
import { LABEL_DB } from "@repo/core/modules/label/database/label.tables";
import { UsedLabelsDomainService } from "@repo/core/modules/label/domain/services/used-labels/used-labels.domain-service";
import { LabelService } from "@repo/core/modules/label/label.service";
import { ListTaskLabelsQueryHandler } from "@repo/core/modules/label/queries/list-task-labels/list-task-labels.query-handler";
import { ListUsedLabelsQueryHandler } from "@repo/core/modules/label/queries/list-used-labels/list-used-labels.query-handler";
import { LabelAccessService } from "@repo/core/modules/label/services/label-access/label-access.service";
import { LabelAskedService } from "@repo/core/modules/label/services/label-asked/label-asked.service";
import { LabelEditService } from "@repo/core/modules/label/services/label-edit/label-edit.service";
import { LabelFillService } from "@repo/core/modules/label/services/label-fill/label-fill.service";
import { LabelFoundService } from "@repo/core/modules/label/services/label-found/label-found.service";
import { LabelNameOutboxService } from "@repo/core/modules/label/services/label-outbox/label-name-outbox.service";
import { TaskLabelOutboxService } from "@repo/core/modules/label/services/label-outbox/task-label-outbox.service";
import { LabelOwnerService } from "@repo/core/modules/label/services/label-owner/label-owner.service";
import { LabelReadService } from "@repo/core/modules/label/services/label-read/label-read.service";
import { LabelRemoteService } from "@repo/core/modules/label/services/label-remote/label-remote.service";
import { LabelRenameService } from "@repo/core/modules/label/services/label-rename/label-rename.service";
import { LabelTaskService } from "@repo/core/modules/label/services/label-task/label-task.service";
import { LabelWatchService } from "@repo/core/modules/label/services/label-watch/label-watch.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreTeamModule } from "@repo/core/modules/team/team.module";

@Module({
  imports: [
    CoreFlowModule,
    CorePreferenceModule,
    CoreSessionModule,
    CoreTaskModule,
    CoreTeamModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(LABEL_DB),
    { provide: LABEL_SET_REPOSITORY, useClass: LabelSetRepository },
    { provide: LABEL_NAMES_REPOSITORY, useClass: LabelNamesRepository },
    UsedLabelsDomainService,
    LabelAccessService,
    LabelTaskService,
    LabelWatchService,
    LabelFoundService,
    LabelEditService,
    LabelFillService,
    LabelOwnerService,
    LabelAskedService,
    LabelReadService,
    LabelRenameService,
    LabelRemoteService,
    TaskLabelOutboxService,
    LabelNameOutboxService,
    LabelService,
    SetLabelsCommandHandler,
    RenameLabelCommandHandler,
    HideLabelCommandHandler,
    DismissFoundLabelCommandHandler,
    UndoLabelNamesCommandHandler,
    ListTaskLabelsQueryHandler,
    ListUsedLabelsQueryHandler,
  ],
  exports: [LabelService],
})
export class CoreLabelModule {}
