import { Injectable } from "@nestjs/common";
import type {
  SyncOutbox,
  SyncRow,
  SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { afterRow } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncWithdrawalOutboxService } from "@repo/core/modules/sync/services/sync-withdrawal-outbox/sync-withdrawal-outbox.service";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  SYNC_MUTATION_NAMES,
  type SyncMutationName,
  type TaskActivitySaveArgs,
} from "@repo/server-contract/sync.contract";

const PAGE_SIZE = 200;

interface Withdrawn {
  taskIds: ReadonlySet<string>;
  rowIds: Set<string>;
}

const LISTED_BY_TASK: ReadonlySet<SyncMutationName> = new Set([
  SYNC_MUTATION_NAMES.TASK_ACTIVITY_SAVE,
  SYNC_MUTATION_NAMES.DOCUMENT_SAVE,
]);

function isOf(row: SyncRow, { taskIds, rowIds }: Withdrawn): boolean {
  return (
    taskIds.has(row.id) ||
    ("taskId" in row &&
      typeof row.taskId === "string" &&
      taskIds.has(row.taskId)) ||
    ("threadId" in row &&
      typeof row.threadId === "string" &&
      rowIds.has(row.threadId))
  );
}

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

  private async withdraw(
    writer: SyncWriter,
    taskIds: readonly string[],
  ): Promise<void> {
    const at = this.clock.now();
    const deletedAt = at.toISOString();
    const withdrawn: Withdrawn = {
      taskIds: new Set(taskIds),
      rowIds: new Set(),
    };
    const keep = (
      name: SyncMutationName,
      rows: readonly SyncRow[],
    ): Promise<void> =>
      this.withdrawals.keep(writer, {
        name,
        rows: rows.map((row) => ({ ...row, updatedAt: deletedAt, deletedAt })),
        at,
      });
    for (const outbox of this.outboxes.all()) {
      for await (const page of this.pagesOf(outbox, writer)) {
        const rows = page.filter((row) => isOf(row, withdrawn));
        for (const { id } of rows) {
          withdrawn.rowIds.add(id);
        }
        await keep(outbox.name, rows);
      }
    }
    await keep(
      SYNC_MUTATION_NAMES.COMMENT_SAVE,
      await this.comments.repliesToOthers(writer, taskIds),
    );
    await keep(
      SYNC_MUTATION_NAMES.DOCUMENT_SAVE,
      await this.documents.rowsOfTasks(writer, taskIds),
    );
    await this.withdrawals.keep(writer, {
      name: SYNC_MUTATION_NAMES.TASK_ACTIVITY_SAVE,
      rows: taskIds.map((id) => activityOf(id, deletedAt)),
      at,
    });
  }

  private async *pagesOf(
    outbox: SyncOutbox,
    writer: SyncWriter,
  ): AsyncGenerator<readonly SyncRow[]> {
    if (LISTED_BY_TASK.has(outbox.name)) {
      return;
    }
    const scope = { ...writer, since: null, limit: PAGE_SIZE };
    let page = await outbox.uploadPage({ ...scope, after: null });
    let last = page.at(-1);
    while (last !== undefined) {
      yield page;
      page = await outbox.uploadPage({ ...scope, after: afterRow(last) });
      last = page.at(-1);
    }
  }
}
