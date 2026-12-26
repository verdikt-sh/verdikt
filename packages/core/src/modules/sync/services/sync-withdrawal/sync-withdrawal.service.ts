import { Injectable } from "@nestjs/common";
import {
  syncOutboxNamed,
  type SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type CommentRowsOfTasks,
  CommentService,
} from "@repo/core/modules/comment/comment.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  type DocumentSaveArgs,
  ShareableDocumentService,
} from "@repo/core/modules/shareable-document/shareable-document.service";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import {
  SyncWithdrawalOutboxService,
  type WithdrawnRows,
} from "@repo/core/modules/sync/services/sync-withdrawal-outbox/sync-withdrawal-outbox.service";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  SYNC_MUTATION_NAMES,
  type CommentThreadSaveArgs,
  type TaskActivitySaveArgs,
} from "@repo/server-contract/sync.contract";

const WITHDRAWN_TEXT = "…";

const WITHDRAWN_THREAD_PATH = `${WITHDRAWN_TEXT}.md`;

const WITHDRAWN_ANCHOR: CommentThreadSaveArgs["anchor"] = {
  unit: "block",
  exact: WITHDRAWN_TEXT,
  prefix: null,
  suffix: null,
};

function activityOf(id: string, at: string): TaskActivitySaveArgs {
  return {
    id,
    visibility: "private",
    createdAt: at,
    updatedAt: at,
    deletedAt: at,
    flowName: null,
    personal: true,
    runStatus: null,
    stepName: null,
    stepRound: 0,
    stepIndex: 0,
    stepCount: 0,
    sessions: 0,
    working: 0,
    needsInput: 0,
    failed: 0,
  };
}

@Injectable()
export class SyncWithdrawalService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly tasks: TaskService,
    private readonly activities: TaskActivityService,
    private readonly comments: CommentService,
    private readonly documents: ShareableDocumentService,
    private readonly outboxes: SyncOutboxesService,
    private readonly withdrawals: SyncWithdrawalOutboxService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async withdrawFlowConversations(): Promise<void> {
    try {
      const personal = await this.preferences.localIdentity(this.clock.now());
      const shared = (await this.tasks.flowConversationOwners()).filter(
        ({ orgId }) => orgId !== personal.orgId,
      );
      for (const orgId of new Set(shared.map((task) => task.orgId))) {
        const here = shared.filter((task) => task.orgId === orgId);
        for (const owner of new Set(here.map((task) => task.owner))) {
          const taskIds = here
            .filter((task) => task.owner === owner)
            .map(({ taskId }) => taskId);
          await this.withdraw({ orgId, owner }, taskIds);
          await this.activities.forgetTasks(taskIds);
          await this.tasks.returnToPersonal({ orgId, taskIds, to: personal });
        }
      }
    } catch (error) {
      this.logger.warn("the flow conversations could not be withdrawn", {
        err: error,
      });
    }
  }

  public async withdrawTasks(
    writer: SyncWriter,
    {
      taskIds,
      writtenAs,
    }: { taskIds: readonly string[]; writtenAs: SyncWriter },
  ): Promise<void> {
    const at = this.clock.now().toISOString();
    const tasks = await this.tasks.rowsOfTasks(writtenAs, taskIds);
    await this.keep(writer, {
      name: SYNC_MUTATION_NAMES.TASK_SAVE,
      rows: tasks.map((task) => ({
        ...task,
        title: WITHDRAWN_TEXT,
        repoName: WITHDRAWN_TEXT,
        repoRemote: null,
        branch: null,
      })),
    });
    await this.keep(writer, {
      name: SYNC_MUTATION_NAMES.TASK_ACTIVITY_SAVE,
      rows: taskIds.map((id) => activityOf(id, at)),
    });
  }

  public async withdrawComments(
    writer: SyncWriter,
    { threads, comments, resolutionIds }: CommentRowsOfTasks,
  ): Promise<void> {
    await syncOutboxNamed(
      this.outboxes.all(),
      SYNC_MUTATION_NAMES.COMMENT_THREAD_RESOLVE,
    ).drop(writer, resolutionIds);
    await this.keep(writer, {
      name: SYNC_MUTATION_NAMES.COMMENT_THREAD_SAVE,
      rows: threads.map((thread) => ({
        ...thread,
        path: WITHDRAWN_THREAD_PATH,
        anchor: WITHDRAWN_ANCHOR,
      })),
    });
    await this.keep(writer, {
      name: SYNC_MUTATION_NAMES.COMMENT_SAVE,
      rows: comments.map((comment) => ({ ...comment, body: "" })),
    });
  }

  public withdrawDocuments(
    writer: SyncWriter,
    documents: readonly DocumentSaveArgs[],
  ): Promise<void> {
    return this.keep(writer, {
      name: SYNC_MUTATION_NAMES.DOCUMENT_SAVE,
      rows: documents.map((document) => ({
        ...document,
        path: WITHDRAWN_TEXT,
      })),
    });
  }

  public cancelDocuments(
    writer: SyncWriter,
    documents: readonly DocumentSaveArgs[],
  ): Promise<void> {
    return this.withdrawals.remove(writer, {
      name: SYNC_MUTATION_NAMES.DOCUMENT_SAVE,
      ids: documents.map(({ id }) => id),
    });
  }

  private async withdraw(
    writer: SyncWriter,
    taskIds: readonly string[],
  ): Promise<void> {
    await this.withdrawTasks(writer, { taskIds, writtenAs: writer });
    await this.withdrawComments(
      writer,
      await this.comments.rowsOfTasks(writer, taskIds),
    );
    await this.withdrawDocuments(
      writer,
      await this.documents.rowsOfTasks(writer, taskIds),
    );
  }

  private async keep(
    writer: SyncWriter,
    { name, rows }: Omit<WithdrawnRows, "at">,
  ): Promise<void> {
    const at = this.clock.now();
    const deletedAt = at.toISOString();
    await syncOutboxNamed(this.outboxes.all(), name).drop(
      writer,
      rows.map(({ id }) => id),
    );
    await this.withdrawals.keep(writer, {
      name,
      rows: rows.map((row) => ({ ...row, updatedAt: deletedAt, deletedAt })),
      at,
    });
  }
}
