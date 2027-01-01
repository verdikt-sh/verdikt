import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type { SyncOutbox, SyncWriter } from "@repo/core/libs/sync/sync-outbox";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  COMMENT_THREAD_REPOSITORY,
  type CommentThreadRepositoryPort,
  type CommentWriter,
  type StrayComment,
  type TaskWriter,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import type { CommentThreadAggregate } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";
import type { CommentEntity } from "@repo/core/modules/comment/domain/comment-thread/comment/comment.entity";
import {
  type CommentArrival,
  CommentsPulledEvent,
} from "@repo/core/modules/comment/domain/comment-thread/comments-pulled.event";
import {
  CommentArrivalDomainService,
  type PulledComment,
} from "@repo/core/modules/comment/domain/services/comment-arrival/comment-arrival.domain-service";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import type { CommentThreadResponseDto } from "@repo/core/modules/comment/mappers/comment-thread.response.dto";
import { CommentAuthorService } from "@repo/core/modules/comment/services/comment-author/comment-author.service";
import {
  CommentCountService,
  type MemberCommentSize,
  type OpenThreadCounts,
} from "@repo/core/modules/comment/services/comment-count/comment-count.service";
import { CommentOutboxService } from "@repo/core/modules/comment/services/comment-outbox/comment-outbox.service";
import type {
  CommentSaveArgs,
  CommentThreadSaveArgs,
} from "@repo/core/modules/comment/services/comment-outbox/comment-outbox.types";
import { CommentOwnerService } from "@repo/core/modules/comment/services/comment-owner/comment-owner.service";
import { CommentResolutionOutboxService } from "@repo/core/modules/comment/services/comment-resolution-outbox/comment-resolution-outbox.service";
import { CommentThreadOutboxService } from "@repo/core/modules/comment/services/comment-thread-outbox/comment-thread-outbox.service";
import {
  type CommentThreadText,
  CommentThreadTextService,
} from "@repo/core/modules/comment/services/comment-thread-text/comment-thread-text.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

export type {
  CommentArgs,
  CommentKind,
  CommentSaveArgs,
  CommentThreadSaveArgs,
  CommentOutboxEntry,
  CommentResolveArgs,
  CommentResolutionEntry,
} from "@repo/core/modules/comment/services/comment-outbox/comment-outbox.types";

export type { OpenThreadCounts };

export type { CommentArrival, CommentThreadText };

export type {
  CommentResponseDto,
  CommentThreadResponseDto,
} from "@repo/core/modules/comment/mappers/comment-thread.response.dto";

export interface CommentedDocumentMove {
  taskId: string;
  from: string;
  to: string;
}

export interface CommentCountInput {
  taskIds: readonly string[];
}

export interface CommentTaskPlaces {
  shared: ReadonlySet<string>;
  away: ReadonlySet<string>;
  conversations: ReadonlySet<string>;
  mine: ReadonlySet<string>;
  mineAnywhere: ReadonlySet<string>;
  returned: ReadonlySet<string>;
}

export interface CommentRowsOfTasks {
  threads: CommentThreadSaveArgs[];
  comments: CommentSaveArgs[];
  resolutionIds: string[];
}

export interface TaskCommentsReturnInput {
  taskId: string;
  from: SyncWriter;
  to: CommentWriter;
  withdraw: (rows: CommentRowsOfTasks) => Promise<void>;
}

export interface RemoteCommentChange {
  seq: number;
  row: Readonly<Record<string, unknown>>;
}

export interface RemoteCommentRows {
  orgId: string;
  owner: string;
  reached: number;
  cursor: number;
  threads: readonly Readonly<Record<string, unknown>>[];
  comments: readonly RemoteCommentChange[];
  places: (taskIds: readonly string[]) => Promise<CommentTaskPlaces>;
}

@Injectable()
export class CommentService {
  readonly #mapper = new CommentThreadMapper();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(COMMENT_DB) private readonly db: CommentDb,
    @Inject(COMMENT_THREAD_REPOSITORY)
    private readonly threads: CommentThreadRepositoryPort,
    private readonly threadOutbox: CommentThreadOutboxService,
    private readonly commentOutbox: CommentOutboxService,
    private readonly resolutions: CommentResolutionOutboxService,
    private readonly authors: CommentAuthorService,
    private readonly owners: CommentOwnerService,
    private readonly counts: CommentCountService,
    private readonly texts: CommentThreadTextService,
    private readonly clock: ClockService,
    private readonly arrivals: CommentArrivalDomainService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "comment" });
  }

  public applyRemote(rows: RemoteCommentRows): Promise<ReadonlySet<string>> {
    return this.owners.write(() => this.applyPulled(rows));
  }

  private async applyPulled(
    rows: RemoteCommentRows,
  ): Promise<ReadonlySet<string>> {
    const pulled = new Map<string, CommentThreadAggregate>();
    for (const row of rows.threads) {
      const thread = this.read(() =>
        this.#mapper.threadFromRemote({ orgId: rows.orgId, row }),
      );
      if (thread !== null) {
        pulled.set(thread.id, thread);
      }
    }
    const pulledReplies = new Map<string, PulledComment[]>();
    for (const { seq, row } of rows.comments) {
      const remote = this.read(() =>
        this.#mapper.commentFromRemote({ orgId: rows.orgId, row }),
      );
      if (remote !== null) {
        pulledReplies.set(remote.threadId, [
          ...(pulledReplies.get(remote.threadId) ?? []),
          { comment: remote.comment, seq },
        ]);
      }
    }
    const replies = new Map(
      [...pulledReplies].map(([threadId, each]) => [
        threadId,
        each.map(({ comment }) => comment),
      ]),
    );
    const named = new Set([...pulled.keys(), ...replies.keys()]);
    const stored = new Map(
      (await this.threads.findByIds([...named])).map((kept) => [kept.id, kept]),
    );
    const found: CommentThreadAggregate[] = [];
    const strays: StrayComment[] = [];
    for (const id of named) {
      const thread = pulled.get(id) ?? stored.get(id) ?? null;
      if (thread === null) {
        strays.push(...this.strays({ id, replies, owner: rows.owner }));
      } else {
        found.push(thread);
      }
    }
    const places = await rows.places([
      ...new Set(found.map(({ taskId }) => taskId)),
    ]);
    const applied: CommentThreadAggregate[] = [];
    const away: string[] = [];
    const arrivals: CommentArrival[] = [];
    for (const thread of found) {
      if (places.conversations.has(thread.taskId)) {
        this.logger.info(
          "a pulled comment thread's task is a flow conversation, it is skipped",
          { threadId: thread.id, taskId: thread.taskId },
        );
        continue;
      }
      if (places.returned.has(thread.taskId)) {
        this.logger.info(
          "a pulled comment thread's task was taken back from the organisation, it is skipped",
          { threadId: thread.id, taskId: thread.taskId },
        );
        continue;
      }
      const lands =
        thread.owner === rows.owner
          ? places.shared.has(thread.taskId)
          : !places.away.has(thread.taskId);
      if (lands) {
        applied.push(
          this.#mapper.withComments(thread, replies.get(thread.id) ?? []),
        );
        arrivals.push(
          ...this.arrivals.arrivals({
            thread,
            stored: stored.get(thread.id) ?? null,
            pulled: pulledReplies.get(thread.id) ?? [],
            me: rows.owner,
            documentMine: places.mine.has(thread.taskId),
          }),
        );
      } else {
        this.logger.info(
          "a pulled comment thread's task is not on this device, it is skipped",
          { threadId: thread.id, taskId: thread.taskId },
        );
        if (thread.owner !== rows.owner) {
          away.push(thread.id);
        }
      }
    }
    await this.threads.applyRemote({
      owner: rows.owner,
      threads: applied,
      strays,
      away,
      threadsOnMyTasks: new Set(
        applied
          .filter(({ taskId }) => places.mineAnywhere.has(taskId))
          .map(({ id }) => id),
      ),
    });
    this.events.publish(
      new CommentsPulledEvent(rows.orgId, {
        reached: rows.reached,
        cursor: rows.cursor,
        arrivals,
      }),
    );
    return new Set(applied.map((thread) => thread.taskId));
  }

  public forgetMemberTasks(taskIds: ReadonlySet<string>): Promise<void> {
    return this.threads.forgetMemberTasks([...taskIds]);
  }

  public leaveOrganisation(orgId: string, to: CommentWriter): Promise<void> {
    return this.owners.leaveOrganisation(orgId, to);
  }

  public followTasks(tasks: readonly TaskWriter[]): Promise<void> {
    return this.owners.followTasks(tasks.map(({ taskId }) => taskId));
  }

  public returnTask({
    taskId,
    from,
    to,
    withdraw,
  }: TaskCommentsReturnInput): Promise<void> {
    return this.owners.write(async () => {
      const left = await this.rowsOfTasks(from, [taskId]);
      const followed = await this.rowsOfTasks(to, [taskId]);
      await withdraw({
        threads: [...left.threads, ...followed.threads],
        comments: [...left.comments, ...followed.comments],
        resolutionIds: left.resolutionIds,
      });
      await this.threads.returnTask({ taskId, orgId: from.orgId, to });
    });
  }

  public moveDocument(move: CommentedDocumentMove): Promise<void> {
    return this.owners.write(() =>
      this.threads.moveDocument({ ...move, at: this.clock.now() }),
    );
  }

  public async rowsOfTasks(
    writer: SyncWriter,
    taskIds: readonly string[],
  ): Promise<CommentRowsOfTasks> {
    return {
      threads: await this.threadOutbox.rowsOfTasks(writer, taskIds),
      comments: await this.commentOutbox.rowsOfTasks(writer, taskIds),
      resolutionIds: await this.resolutions.idsOfTasks(writer.orgId, taskIds),
    };
  }

  public syncOutboxes(): readonly SyncOutbox[] {
    return [this.threadOutbox, this.commentOutbox, this.resolutions];
  }

  public async count({ taskIds }: CommentCountInput): Promise<number> {
    const rows = await this.db
      .selectFrom("comment")
      .innerJoin("comment_thread", "comment_thread.id", "comment.thread_id")
      .select((eb) => [
        "comment_thread.task_id",
        eb.fn.countAll<number | string>().as("live"),
      ])
      .where("comment.deleted_at", "is", null)
      .where("comment_thread.deleted_at", "is", null)
      .groupBy("comment_thread.task_id")
      .execute();
    const wanted = new Set(taskIds);
    return rows
      .filter((row) => wanted.has(row.task_id))
      .reduce((sum, row) => sum + Number(row.live), 0);
  }

  public openThreadCounts(
    taskIds: readonly string[] | null,
  ): Promise<OpenThreadCounts> {
    return this.counts.openThreadCounts(taskIds);
  }

  public memberSizes(): Promise<MemberCommentSize[]> {
    return this.counts.memberSizes();
  }

  public taskOfThread(threadId: string): Promise<string | null> {
    return this.counts.taskOfThread(threadId);
  }

  public threadTexts(
    threadIds: readonly string[],
  ): Promise<ReadonlyMap<string, CommentThreadText>> {
    return this.texts.textsOf(threadIds);
  }

  public async threadsOf(taskId: string): Promise<CommentThreadResponseDto[]> {
    const [naming, threads] = await Promise.all([
      this.authors.namingOfTask({ at: this.clock.now(), taskId }),
      this.threads.findByTasks([taskId]),
    ]);
    return threads.map((thread) => this.#mapper.toResponse(thread, naming));
  }

  private strays({
    id,
    replies,
    owner,
  }: {
    id: string;
    replies: ReadonlyMap<string, readonly CommentEntity[]>;
    owner: string;
  }): StrayComment[] {
    const all = replies.get(id) ?? [];
    if (all.some((comment) => comment.owner === owner)) {
      this.logger.info(
        "a pulled comment's thread is not on this device, it is skipped",
        { threadId: id },
      );
    }
    return all
      .filter((comment) => comment.owner !== owner)
      .map((comment) => this.#mapper.toStray({ threadId: id, comment }));
  }

  private read<Row>(parse: () => Row | null): Row | null {
    try {
      const row = parse();
      if (row === null) {
        this.logger.warn(
          "a pulled comment row could not be read, it is skipped",
        );
      }
      return row;
    } catch (error) {
      this.logger.warn(
        "a pulled comment row could not be read, it is skipped",
        {
          err: error,
        },
      );
      return null;
    }
  }
}
