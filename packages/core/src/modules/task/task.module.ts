import { Module } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { CoreAgentAccountModule } from "@repo/core/modules/agent-account/agent-account.module";
import { CoreAgentProviderModule } from "@repo/core/modules/agent-provider/agent-provider.module";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { SessionService } from "@repo/core/modules/session/session.service";
import { AddSessionCommandHandler } from "@repo/core/modules/task/commands/add-session/add-session.command-handler";
import { ChangeFlowCommandHandler } from "@repo/core/modules/task/commands/change-flow/change-flow.command-handler";
import { CreateTaskCommandHandler } from "@repo/core/modules/task/commands/create-task/create-task.command-handler";
import { MoveTaskCommandHandler } from "@repo/core/modules/task/commands/move-task/move-task.command-handler";
import { NewFlowCommandHandler } from "@repo/core/modules/task/commands/new-flow/new-flow.command-handler";
import { PinTaskCommandHandler } from "@repo/core/modules/task/commands/pin-task/pin-task.command-handler";
import { RenameTaskCommandHandler } from "@repo/core/modules/task/commands/rename-task/rename-task.command-handler";
import { RetryWorktreeCommandHandler } from "@repo/core/modules/task/commands/retry-worktree/retry-worktree.command-handler";
import { TurnTaskCommandHandler } from "@repo/core/modules/task/commands/turn-task/turn-task.command-handler";
import { UnpinTaskCommandHandler } from "@repo/core/modules/task/commands/unpin-task/unpin-task.command-handler";
import { WriteToolCommandHandler } from "@repo/core/modules/task/commands/write-tool/write-tool.command-handler";
import { PickedUpTaskRepository } from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository";
import {
  PICKED_UP_TASK_REPOSITORY,
  type PickedUpTaskRepositoryPort,
} from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository.port";
import { TASK_DB } from "@repo/core/modules/task/database/task.tables";
import { TaskRepository } from "@repo/core/modules/task/database/task/task.repository";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskOrderDomainService } from "@repo/core/modules/task/domain/services/task-order/task-order.domain-service";
import { TaskTitleDomainService } from "@repo/core/modules/task/domain/services/task-title/task-title.domain-service";
import { GetSessionAdditionsQueryHandler } from "@repo/core/modules/task/queries/get-session-additions/get-session-additions.query-handler";
import { ListArchivedQueryHandler } from "@repo/core/modules/task/queries/list-archived/list-archived.query-handler";
import { ListTasksQueryHandler } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query-handler";
import { ConversationListService } from "@repo/core/modules/task/services/conversation-list/conversation-list.service";
import { TaskBranchService } from "@repo/core/modules/task/services/task-branch/task-branch.service";
import { TaskConversationService } from "@repo/core/modules/task/services/task-conversation/task-conversation.service";
import { TaskCreationService } from "@repo/core/modules/task/services/task-creation/task-creation.service";
import { TaskCutLaunchService } from "@repo/core/modules/task/services/task-cut-launch/task-cut-launch.service";
import { TaskFlowTurnService } from "@repo/core/modules/task/services/task-flow-turn/task-flow-turn.service";
import { StoredTaskListService } from "@repo/core/modules/task/services/task-list/stored-task-list.service";
import {
  TASK_LIST,
  type TaskListPort,
} from "@repo/core/modules/task/services/task-list/task-list.port";
import { TaskOrganisationService } from "@repo/core/modules/task/services/task-organisation/task-organisation.service";
import { TaskOriginService } from "@repo/core/modules/task/services/task-origin/task-origin.service";
import { TaskOutboxService } from "@repo/core/modules/task/services/task-outbox/task-outbox.service";
import { TaskPickUpService } from "@repo/core/modules/task/services/task-pick-up/task-pick-up.service";
import { TaskSessionTitleService } from "@repo/core/modules/task/services/task-session-title/task-session-title.service";
import { TaskSessionTurnService } from "@repo/core/modules/task/services/task-session-turn/task-session-turn.service";
import { TaskStartChoiceService } from "@repo/core/modules/task/services/task-start-choice/task-start-choice.service";
import { TaskStorageService } from "@repo/core/modules/task/services/task-storage/task-storage.service";
import { TaskToolService } from "@repo/core/modules/task/services/task-tool/task-tool.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { CoreToolModule } from "@repo/core/modules/tool/tool.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@Module({
  imports: [
    CoreAgentAccountModule,
    CoreAgentProviderModule,
    CoreDeviceStorageModule,
    CoreWorktreeModule,
    CorePreferenceModule,
    CoreSessionModule,
    CoreFlowModule,
    CoreToolModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(TASK_DB),
    { provide: TASK_REPOSITORY, useClass: TaskRepository },
    { provide: PICKED_UP_TASK_REPOSITORY, useClass: PickedUpTaskRepository },
    {
      provide: TASK_LIST,
      useFactory: (
        tasks: TaskRepositoryPort,
        worktrees: WorktreeService,
        sessions: SessionService,
        taskOrder: TaskOrderDomainService,
        clock: ClockService,
        events: EventBus,
        pickedUp: PickedUpTaskRepositoryPort,
        pickUps: TaskPickUpService,
        preferences: PreferenceService,
        flows: FlowService,
        conversationList: ConversationListService,
      ): TaskListPort =>
        new StoredTaskListService(
          tasks,
          worktrees,
          sessions,
          taskOrder,
          clock,
          events,
          pickedUp,
          pickUps,
          preferences,
          flows,
          conversationList,
        ),
      inject: [
        TASK_REPOSITORY,
        WorktreeService,
        SessionService,
        TaskOrderDomainService,
        ClockService,
        EventBus,
        PICKED_UP_TASK_REPOSITORY,
        TaskPickUpService,
        PreferenceService,
        FlowService,
        ConversationListService,
      ],
    },
    ConversationListService,
    TaskOrderDomainService,
    TaskTitleDomainService,
    TaskOutboxService,
    TaskConversationService,
    TaskCreationService,
    TaskStartChoiceService,
    TaskOriginService,
    TaskPickUpService,
    TaskOrganisationService,
    TaskStorageService,
    TaskService,
    ListTasksQueryHandler,
    ListArchivedQueryHandler,
    GetSessionAdditionsQueryHandler,
    MoveTaskCommandHandler,
    CreateTaskCommandHandler,
    ChangeFlowCommandHandler,
    NewFlowCommandHandler,
    RetryWorktreeCommandHandler,
    AddSessionCommandHandler,
    RenameTaskCommandHandler,
    TurnTaskCommandHandler,
    PinTaskCommandHandler,
    UnpinTaskCommandHandler,
    WriteToolCommandHandler,
    TaskSessionTurnService,
    TaskBranchService,
    TaskFlowTurnService,
    TaskToolService,
    TaskCutLaunchService,
    TaskSessionTitleService,
  ],
  exports: [TaskService],
})
export class CoreTaskModule {}
