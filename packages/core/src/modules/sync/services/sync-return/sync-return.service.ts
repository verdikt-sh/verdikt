import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type CommentRowsOfTasks,
  CommentService,
} from "@repo/core/modules/comment/comment.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  PreferenceService,
  type WriteIdentity,
} from "@repo/core/modules/preference/preference.service";
import {
  type DocumentSaveArgs,
  ShareableDocumentService,
} from "@repo/core/modules/shareable-document/shareable-document.service";
import { OnlyOnServerException } from "@repo/core/modules/sync/domain/sync-organisation/only-on-server.exceptions";
import { ReturnEndedEvent } from "@repo/core/modules/sync/domain/sync-organisation/return-ended.event";
import { SyncOnlyOnServerService } from "@repo/core/modules/sync/services/sync-only-on-server/sync-only-on-server.service";
import {
  type ReturnedTask,
  type ReturnUnderWay,
  SyncReturnedTaskService,
} from "@repo/core/modules/sync/services/sync-returned-task/sync-returned-task.service";
import { SyncRunnersService } from "@repo/core/modules/sync/services/sync-runners/sync-runners.service";
import { SyncWithdrawalOutboxService } from "@repo/core/modules/sync/services/sync-withdrawal-outbox/sync-withdrawal-outbox.service";
import { SyncWithdrawalService } from "@repo/core/modules/sync/services/sync-withdrawal/sync-withdrawal.service";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { TaskFolderMissingException } from "@repo/core/modules/task/domain/task/task.exceptions";
import { TaskService } from "@repo/core/modules/task/task.service";

interface RowsWithdrawal {
  comments: (rows: CommentRowsOfTasks) => Promise<void>;
  documents: (rows: readonly DocumentSaveArgs[]) => Promise<void>;
}

const WITHDRAWS_NOTHING: RowsWithdrawal = {
  comments: () => Promise.resolve(),
  documents: () => Promise.resolve(),
};

@Injectable()
export class SyncReturnService {
  private readonly logger: LoggerPort;
  private readonly turns = new KeyedQueue();

  public constructor(
    private readonly tasks: TaskService,
    private readonly activities: TaskActivityService,
    private readonly comments: CommentService,
    private readonly documents: ShareableDocumentService,
    private readonly withdrawals: SyncWithdrawalService,
    private readonly withdrawalOutbox: SyncWithdrawalOutboxService,
    private readonly returned: SyncReturnedTaskService,
    private readonly runners: SyncRunnersService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly onlyThere: SyncOnlyOnServerService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public moveToPersonal(
    taskId: string,
    { leavesBehind }: { leavesBehind: boolean },
  ): Promise<void> {
    return this.afterReturnThat({ taskId, leavesBehind }, async () => {
      const from = await this.tasks.organisationToLeave(taskId);
      if (from !== null) {
        await this.moveFrom(from, { taskId, leavesBehind });
      }
      if (leavesBehind) {
        await this.onlyThere.leaveBehind(taskId);
      }
    });
  }

  private moveFrom(
    from: Omit<ReturnedTask, "taskId">,
    { taskId, leavesBehind }: { taskId: string; leavesBehind: boolean },
  ): Promise<void> {
    return this.onlyThere.whileNothingLeaves(from.orgId, async () => {
      if (!leavesBehind) {
        await this.onlyThere.assertNothing({ orgId: from.orgId, taskId });
      }
      if ((await this.documents.placeOf(taskId, [from])) !== "here") {
        throw folderMissing(taskId);
      }
      const task = { taskId, ...from, stage: "returning" as const };
      await this.returned.begin(task, this.clock.now());
      await this.finish(task);
    });
  }

  public afterReturn(taskId: string, work: () => Promise<void>): Promise<void> {
    return this.afterReturnThat({ taskId, leavesBehind: false }, work);
  }

  private afterReturnThat(
    { taskId, leavesBehind }: { taskId: string; leavesBehind: boolean },
    work: () => Promise<void>,
  ): Promise<void> {
    return this.turns.run(taskId, async () => {
      for (const task of await this.returned.underWay()) {
        if (task.taskId === taskId) {
          await this.end(task, leavesBehind);
        }
      }
      await work();
    });
  }

  public async resume(): Promise<void> {
    try {
      for (const { taskId } of await this.returned.underWay()) {
        await this.afterReturn(taskId, () => Promise.resolve()).catch(
          (error: unknown) => {
            this.logger.warn("a task could not be returned to Personal", {
              taskId,
              err: error,
            });
          },
        );
      }
    } catch (error) {
      this.logger.warn("the tasks being returned could not be read", {
        err: error,
      });
    }
  }

  public async followWithdrawal(taskId: string, orgId: string): Promise<void> {
    try {
      await this.followNow(taskId, orgId);
    } catch (error) {
      if (!(error instanceof OnlyOnServerException)) {
        throw error;
      }
      this.logger.info(
        "a task returned to Personal elsewhere waits for what is only on its server",
        { taskId, orgId, err: error },
      );
    }
  }

  private followNow(taskId: string, orgId: string): Promise<void> {
    return this.afterReturn(taskId, async () => {
      const owner = await this.tasks.ownerOf(taskId);
      if (owner?.orgId !== orgId || (await this.tasks.waitsForServer(taskId))) {
        return;
      }
      const task = { taskId, ...owner, stage: "following" as const };
      await this.returned.begin(task, this.clock.now());
      await this.follow(task, false);
    });
  }

  public async tasksInOrganisationAgain(): Promise<string[]> {
    const returned = await this.returned.all();
    if (returned.length === 0) {
      return [];
    }
    const owners = new Map(
      (await this.tasks.owners()).map(({ taskId, orgId }) => [taskId, orgId]),
    );
    return returned
      .filter(({ taskId, orgId }) => owners.get(taskId) === orgId)
      .map(({ taskId }) => taskId);
  }

  public async leaveOrganisation(orgId: string): Promise<void> {
    const [owners, underWay] = await Promise.all([
      this.tasks.owners(),
      this.returned.underWay(),
    ]);
    const leaving = [...owners, ...underWay].filter(
      (task) => task.orgId === orgId,
    );
    await this.returned.forget(orgId);
    for (const taskId of new Set(leaving.map((task) => task.taskId))) {
      await this.turns.run(taskId, () => Promise.resolve());
    }
    await this.withdrawalOutbox.forget(orgId);
  }

  private async end(
    task: ReturnUnderWay,
    leavesBehind: boolean,
  ): Promise<void> {
    if (task.stage === "following") {
      await this.follow(task, leavesBehind);
      return;
    }
    const place = await this.documents.placeOf(task.taskId, [
      task,
      await this.personal(),
    ]);
    if (place === "unknown") {
      throw folderMissing(task.taskId);
    }
    await (place === "missing" ? this.undo(task) : this.finish(task));
  }

  private follow(task: ReturnedTask, leavesBehind: boolean): Promise<void> {
    return this.onlyThere.whileNothingLeaves(task.orgId, async () => {
      if (!leavesBehind) {
        await this.onlyThere.bringBack(task);
      }
      await this.giveBackTask(task);
      await this.giveBackRows(task, WITHDRAWS_NOTHING);
      await this.recordEnd(task);
    });
  }

  private async finish(task: ReturnedTask): Promise<void> {
    const { taskId, orgId, owner } = task;
    const from = { orgId, owner };
    await this.giveBackTask(task);
    await this.withdrawals.withdrawTasks(from, {
      taskIds: [taskId],
      writtenAs: await this.personal(),
    });
    await this.giveBackRows(task, {
      comments: (rows) => this.withdrawals.withdrawComments(from, rows),
      documents: (rows) => this.withdrawals.withdrawDocuments(from, rows),
    });
    await this.recordEnd(task);
    void this.runners.wake(orgId);
  }

  private async recordEnd(task: ReturnedTask): Promise<void> {
    await this.returned.end(task);
    this.events.publish(new ReturnEndedEvent(task.taskId, task.orgId));
  }

  private async giveBackTask({ taskId, orgId }: ReturnedTask): Promise<void> {
    await this.tasks.returnToPersonal({
      orgId,
      taskIds: [taskId],
      to: await this.personal(),
    });
    await this.activities.forgetTasks([taskId]);
  }

  private async giveBackRows(
    { taskId, orgId, owner }: ReturnedTask,
    withdraw: RowsWithdrawal,
  ): Promise<void> {
    const task = {
      taskId,
      from: { orgId, owner },
      to: await this.personal(),
    };
    await this.comments.returnTask({ ...task, withdraw: withdraw.comments });
    await this.documents.returnTask({ ...task, withdraw: withdraw.documents });
  }

  private personal(): Promise<WriteIdentity> {
    return this.preferences.localIdentity(this.clock.now());
  }

  private async undo(task: ReturnedTask): Promise<void> {
    const { taskId, orgId, owner } = task;
    this.logger.warn(
      "a task stays in its organisation, whose server may hold the only copy of its documents",
      { taskId, orgId },
    );
    if ((await this.tasks.ownerOf(taskId))?.orgId !== orgId) {
      const from = { orgId, owner };
      const to = await this.personal();
      await this.comments.followTasks([{ taskId, ...to }]);
      await this.documents.returnTask({
        taskId,
        from,
        to,
        withdraw: (rows) => this.withdrawals.cancelDocuments(from, rows),
      });
      await this.tasks.moveToOrganisation({ taskId, orgId });
    }
    const here = [{ taskId, orgId, owner }];
    await this.comments.followTasks(here);
    await this.documents.followTasks(here);
    await this.returned.cancel(task);
  }
}

function folderMissing(taskId: string): TaskFolderMissingException {
  return new TaskFolderMissingException(
    `the folder of task ${taskId} is missing, and its documents may only be on the server`,
  );
}
