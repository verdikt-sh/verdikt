import { Module } from "@nestjs/common";
import { CheckpointService } from "@repo/core/modules/checkpoint/checkpoint.service";
import { ReadPutBackCommandHandler } from "@repo/core/modules/checkpoint/commands/read-put-back/read-put-back.command-handler";
import { CHECKPOINT_DB } from "@repo/core/modules/checkpoint/database/checkpoint.tables";
import { CheckpointRefDomainService } from "@repo/core/modules/checkpoint/domain/services/checkpoint-ref/checkpoint-ref.domain-service";
import { CodeRefusalDomainService } from "@repo/core/modules/checkpoint/domain/services/code-refusal/code-refusal.domain-service";
import { RunBranchDomainService } from "@repo/core/modules/checkpoint/domain/services/run-branch/run-branch.domain-service";
import { GetPutBackQueryHandler } from "@repo/core/modules/checkpoint/queries/get-put-back/get-put-back.query-handler";
import { BranchChoiceService } from "@repo/core/modules/checkpoint/services/branch-choice/branch-choice.service";
import { CheckpointTakingService } from "@repo/core/modules/checkpoint/services/checkpoint-taking/checkpoint-taking.service";
import { CodeFileService } from "@repo/core/modules/checkpoint/services/code-file/code-file.service";
import { CodeMoveService } from "@repo/core/modules/checkpoint/services/code-move/code-move.service";
import { CodeStorageService } from "@repo/core/modules/checkpoint/services/code-storage/code-storage.service";
import { CodeSwitchJournalService } from "@repo/core/modules/checkpoint/services/code-switch-journal/code-switch-journal.service";
import { CodeSwitchService } from "@repo/core/modules/checkpoint/services/code-switch/code-switch.service";
import { RunBeforeRestartService } from "@repo/core/modules/checkpoint/services/run-before-restart/run-before-restart.service";
import { RunBranchesService } from "@repo/core/modules/checkpoint/services/run-branches/run-branches.service";
import { RunCodeService } from "@repo/core/modules/checkpoint/services/run-code/run-code.service";
import { RunDocumentService } from "@repo/core/modules/checkpoint/services/run-document/run-document.service";
import { RunReturnService } from "@repo/core/modules/checkpoint/services/run-return/run-return.service";
import { SwitchTargetService } from "@repo/core/modules/checkpoint/services/switch-target/switch-target.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CoreGitModule } from "@repo/core/modules/git/git.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [CoreDeviceStorageModule, CoreGitModule, CoreWorktreeModule],
  providers: [
    CoreDatabaseModule.provideTables(CHECKPOINT_DB),
    CheckpointRefDomainService,
    CodeStorageService,
    CodeRefusalDomainService,
    RunBranchDomainService,
    RunDocumentService,
    BranchChoiceService,
    CheckpointTakingService,
    CodeSwitchJournalService,
    CodeSwitchService,
    CodeMoveService,
    RunBranchesService,
    RunBeforeRestartService,
    RunReturnService,
    SwitchTargetService,
    RunCodeService,
    CodeFileService,
    CheckpointService,
    GetPutBackQueryHandler,
    ReadPutBackCommandHandler,
  ],
  exports: [CheckpointService],
})
export class CoreCheckpointModule {}
