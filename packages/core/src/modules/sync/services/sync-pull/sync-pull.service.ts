import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type { SyncTable } from "@repo/core/libs/sync/sync-table";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { LabelService } from "@repo/core/modules/label/label.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  PullResult,
  SyncChange,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { StorageSeqPulledEvent } from "@repo/core/modules/sync/domain/sync-organisation/storage-seq-pulled.event";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import { isStopped } from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import { SyncReturnService } from "@repo/core/modules/sync/services/sync-return/sync-return.service";
import { SyncReturnedTaskService } from "@repo/core/modules/sync/services/sync-returned-task/sync-returned-task.service";
import { SyncRollbackService } from "@repo/core/modules/sync/services/sync-rollback/sync-rollback.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { SyncSettleService } from "@repo/core/modules/sync/services/sync-settle/sync-settle.service";
import { SyncStatusService } from "@repo/core/modules/sync/services/sync-status/sync-status.service";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TeamService } from "@repo/core/modules/team/team.service";

export const PULL_PAGE_SIZE = 500;

function rowsOf(
  from: readonly SyncChange[],
  table: SyncTable,
): SyncChange["row"][] {
  return from.filter((change) => change.table === table).map(({ row }) => row);
}

function isDeleted(row: SyncChange["row"]): boolean {
  return typeof row.deletedAt === "string";
}

export interface SyncPullRun {
  organisation: SyncOrganisationAggregate;
  signal: AbortSignal;
  announced: (reached: number) => void;
  failed: (retryAfterMs: number | null) => void;
  brought: (changes: readonly SyncChange[]) => Promise<void>;
}

@Injectable()
export class SyncPullService {
  private readonly logger: LoggerPort;
  private readonly storageSeqs = new Map<string, number>();

  public constructor(
    private readonly sync: SyncSessionService,
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly tasks: TaskService,
    private readonly comments: CommentService,
    private readonly labels: LabelService,
    private readonly team: TeamService,
    private readonly activities: TaskActivityService,
    private readonly automations: AutomationService,
    private readonly server: ServerService,
    private readonly clock: ClockService,
    private readonly statuses: SyncStatusService,
    private readonly settles: SyncSettleService,
    private readonly events: EventBus,
    private readonly returns: SyncReturnService,
    private readonly returned: SyncReturnedTaskService,
    private readonly rollbacks: SyncRollbackService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async pull({
    organisation,
    signal,
    announced,
    failed,
    brought,
  }: SyncPullRun): Promise<boolean> {
    const identity = organisation.writer;
    let replay = false;
    let replayed = false;
    while (!signal.aborted) {
      this.settles.pullStarts(organisation.orgId);
      const { cursor: after, lastMutationId, clientId, seen } = organisation;
      const answer = await this.sync.pull({
        identity,
        window: {
          after,
          limit: PULL_PAGE_SIZE,
          seen: { clientId, epoch: seen },
        },
        signal,
      });
      if (!answer.ok) {
        if (isStopped(signal)) {
          return false;
        }
        this.logger.info("a pull did not go through", {
          failure: answer.failure,
        });
        failed(answer.failure === "busy" ? answer.retryAfterMs : null);
        return false;
      }
      const found = await this.rollbacks.foundInPull(organisation, {
        asked: { lastMutationId, cursor: after },
        answer: answer.value,
      });
      if (found !== "none") {
        if (found === "owed") {
          failed(null);
        }
        return false;
      }
      announced(answer.value.reached);
      this.storageAt(organisation.orgId, answer.value.storage);
      const { value } = answer;
      const replays = await this.settles.applying(identity, {
        changes: organisation.owesResend
          ? value.changes.filter(({ row }) => row.owner !== identity.owner)
          : value.changes,
        resending: organisation.resend !== null,
        apply: (changes) => this.apply(organisation, { ...value, changes }),
      });
      if (replays === null) {
        continue;
      }
      replay ||= replays;
      if (organisation.cursor < after) {
        continue;
      }
      organisation.pulled(value.cursor, this.clock.now());
      await this.organisations.save(organisation);
      await brought(value.changes);
      await this.statuses.showPulled();
      if (!answer.value.more) {
        if (!replay || replayed) {
          return true;
        }
        replayed = true;
        replay = false;
        organisation.replay(this.clock.now());
        await this.organisations.save(organisation);
      }
    }
    return false;
  }

  public async prune(orgId: string): Promise<void> {
    try {
      const passed = await this.team.passed(orgId);
      await this.comments.forgetMemberTasks(passed);
      await this.activities.forgetMemberTasks(passed);
    } catch (error) {
      this.logger.warn(
        "the tasks of other members that left the sync window could not be pruned",
        { err: error },
      );
    }
  }

  private storageAt(orgId: string, storage: number | null): void {
    if (storage === null || this.storageSeqs.get(orgId) === storage) {
      return;
    }
    this.storageSeqs.set(orgId, storage);
    this.events.publish(new StorageSeqPulledEvent(orgId, storage));
  }

  private async apply(
    organisation: SyncOrganisationAggregate,
    {
      changes,
      reached,
      cursor,
    }: Pick<PullResult, "changes" | "reached" | "cursor">,
  ): Promise<boolean> {
    const identity = organisation.writer;
    const mine = changes.filter(({ row }) => row.owner === identity.owner);
    const theirs = changes.filter(({ row }) => row.owner !== identity.owner);
    await this.server.learnMembers({
      orgId: identity.orgId,
      owners: new Set(
        theirs.flatMap(({ row }) =>
          typeof row.owner === "string" ? [row.owner] : [],
        ),
      ),
    });
    const { here } = await this.myTasks(identity.orgId);
    await this.labels.receive({
      orgId: identity.orgId,
      tasks: organisation.owesResend
        ? []
        : rowsOf(changes, "task").filter((row) => !isDeleted(row)),
      names: rowsOf(changes, "label_name"),
      resending: organisation.resend !== null,
    });
    await this.team.learnTaskNames({
      orgId: identity.orgId,
      rows: rowsOf(changes, "task"),
    });
    const conversations = new Set(
      (await this.tasks.conversationOwners()).map(({ taskId }) => taskId),
    );
    const tasks = rowsOf(mine, "task").filter((row) => {
      if (typeof row.id === "string" && conversations.has(row.id)) {
        return false;
      }
      if (typeof row.id === "string" && !here.has(row.id)) {
        this.logger.info("a pulled task is not on this device, it is skipped", {
          taskId: row.id,
        });
        return false;
      }
      return true;
    });
    for (const { id } of tasks.filter(isDeleted)) {
      await this.returns.followWithdrawal(String(id), identity.orgId);
    }
    await this.tasks.applyRemote({
      orgId: identity.orgId,
      rows: tasks.filter((row) => !isDeleted(row)),
    });
    const applied = await this.team.applyRemote({
      orgId: identity.orgId,
      tasks: rowsOf(theirs, "task"),
      documents: rowsOf(theirs, "document"),
    });
    await this.comments.forgetMemberTasks(applied.dropped);
    await this.labels.forgetMemberTasks({
      orgId: identity.orgId,
      taskIds: new Set([
        ...applied.withdrawn,
        ...rowsOf(mine, "task")
          .filter(isDeleted)
          .map(({ id }) => String(id)),
      ]),
    });
    const active = await this.activities.applyRemote({
      orgId: identity.orgId,
      rows: rowsOf(theirs, "task_activity"),
    });
    await this.activities.forgetMemberTasks(applied.dropped);
    const commented = await this.comments.applyRemote({
      orgId: identity.orgId,
      owner: identity.owner,
      reached,
      cursor,
      threads: rowsOf(changes, "comment_thread"),
      comments: changes
        .filter(({ table }) => table === "comment")
        .map(({ seq, row }) => ({ seq, row })),
      places: async (taskIds) => {
        const [team, tasksNow, returned] = await Promise.all([
          this.team.placed(identity.orgId, taskIds),
          this.myTasks(identity.orgId),
          this.returned.idsOf(identity.orgId),
        ]);
        return {
          shared: new Set(
            taskIds.filter(
              (id) => tasksNow.here.has(id) || team.mirrored.has(id),
            ),
          ),
          away: new Set(
            taskIds.filter(
              (id) => applied.dropped.has(id) || team.outside.has(id),
            ),
          ),
          conversations,
          mine: new Set(taskIds.filter((id) => tasksNow.here.has(id))),
          mineAnywhere: new Set(
            taskIds.filter((id) => tasksNow.anywhere.has(id)),
          ),
          returned: new Set(
            taskIds.filter((id) => returned.has(id) && !tasksNow.here.has(id)),
          ),
        };
      },
    });
    await this.automations.receive({
      orgId: identity.orgId,
      rows: rowsOf(mine, "automation_copy"),
    });
    this.team.touched([
      ...new Set([
        ...applied.touched,
        ...applied.dropped,
        ...commented,
        ...active,
      ]),
    ]);
    if (mine.length > 0 || commented.size > 0) {
      this.statuses.notePulled();
    }
    return applied.replay;
  }

  private async myTasks(
    orgId: string,
  ): Promise<Record<"here" | "anywhere", ReadonlySet<string>>> {
    const owners = await this.tasks.owners();
    return {
      here: new Set(
        owners
          .filter((task) => task.orgId === orgId)
          .map(({ taskId }) => taskId),
      ),
      anywhere: new Set(owners.map(({ taskId }) => taskId)),
    };
  }
}
