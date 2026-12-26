import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  CONVERSATION_FILE_PORT,
  type ConversationFilePort,
} from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";
import {
  CONVERSATION_UPLOAD_REPOSITORY,
  type ConversationUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import type { ConversationUploadOwner } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";
import { ConversationChunkDomainService } from "@repo/core/modules/conversation-upload/domain/services/conversation-chunk/conversation-chunk.domain-service";
import {
  type ByteRange,
  ConversationFollowDomainService,
  type ConversationLimits,
  type FollowStep,
} from "@repo/core/modules/conversation-upload/domain/services/conversation-follow/conversation-follow.domain-service";
import { ChunkDeliveryService } from "@repo/core/modules/conversation-upload/services/chunk-delivery/chunk-delivery.service";
import { CopyDeletionService } from "@repo/core/modules/conversation-upload/services/copy-deletion/copy-deletion.service";
import { MaskedChunkService } from "@repo/core/modules/conversation-upload/services/masked-chunk/masked-chunk.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { ServerService } from "@repo/core/modules/server/server.service";
import { ConversationKeptEvent } from "@repo/core/modules/session/domain/session/conversation-kept.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { OrganisationLeftEvent } from "@repo/core/modules/sync/domain/sync-organisation/organisation-left.event";
import { ReturnEndedEvent } from "@repo/core/modules/sync/domain/sync-organisation/return-ended.event";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskMovedToOrganisationEvent } from "@repo/core/modules/task/domain/task/task-moved-to-organisation.event";
import { TaskReturnedToPersonalEvent } from "@repo/core/modules/task/domain/task/task-returned-to-personal.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  CONVERSATION_CHUNK_LARGEST_BYTES,
  CONVERSATION_COPY_LARGEST_BYTES,
} from "@repo/server-contract/conversations.contract";
import { CONVERSATIONS_FEATURE } from "@repo/server-contract/protocol";

const RECONCILE_WITHIN_MS = 30 * 24 * 60 * 60 * 1000;

const SHUTDOWN_WAIT_MS = 5000;

const LIMITS: ConversationLimits = {
  copyLargestBytes: CONVERSATION_COPY_LARGEST_BYTES,
  chunkLargestBytes: CONVERSATION_CHUNK_LARGEST_BYTES,
};

type UploadEvent =
  | ConversationKeptEvent
  | ServerStateChangedEvent
  | ServerCheckedEvent
  | OrganisationLeftEvent
  | ReturnEndedEvent
  | TaskMovedToOrganisationEvent
  | TaskReturnedToPersonalEvent;

type Kept = Pick<
  ConversationKeptEvent,
  "conversationFile" | "conversationId" | "sessionId" | "taskId"
>;

type Round = "go-on" | "stop";

type Sent = "again" | "changed" | "conflict" | "settled" | "stop";

type Step = FollowStep | { kind: "missing" };

function keyOf({ orgId, owner }: ConversationUploadOwner): string {
  return `${orgId}/${owner}`;
}

@EventsHandler(
  ConversationKeptEvent,
  ServerStateChangedEvent,
  ServerCheckedEvent,
  OrganisationLeftEvent,
  ReturnEndedEvent,
  TaskMovedToOrganisationEvent,
  TaskReturnedToPersonalEvent,
)
@Injectable()
export class ConversationUploadService implements IEventHandler<UploadEvent> {
  private readonly logger: LoggerPort;
  private readonly rounds = new CoalescedRun(() => this.drain());
  private readonly kept: Kept[] = [];
  private readonly moved = new Set<string>();
  private readonly due = new Map<string, string>();
  private readonly reconciled = new Set<string>();
  private readonly left = new Set<string>();
  private readonly returned = new Map<string, string>();
  private swept = false;
  private readonly storeFull = new Set<string>();
  private closed = false;
  private latest: Promise<void> = Promise.resolve();

  public constructor(
    @Inject(CONVERSATION_UPLOAD_REPOSITORY)
    private readonly uploads: ConversationUploadRepositoryPort,
    @Inject(CONVERSATION_FILE_PORT)
    private readonly files: ConversationFilePort,
    private readonly follow: ConversationFollowDomainService,
    private readonly chunks: ConversationChunkDomainService,
    private readonly server: ServerService,
    private readonly tasks: TaskService,
    private readonly sessions: SessionService,
    private readonly clock: ClockService,
    private readonly masked: MaskedChunkService,
    private readonly delivery: ChunkDeliveryService,
    private readonly copies: CopyDeletionService,
    private readonly sync: SyncService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-upload" });
  }

  public handle(event: UploadEvent): Promise<void> {
    if (this.closed) {
      return Promise.resolve();
    }
    if (event instanceof ConversationKeptEvent) {
      this.kept.push(event);
    }
    if (event instanceof OrganisationLeftEvent) {
      this.left.add(event.orgId);
    }
    if (event instanceof ServerCheckedEvent) {
      this.storeFull.delete(event.orgId);
    }
    if (event instanceof TaskMovedToOrganisationEvent) {
      this.moved.add(event.taskId);
    }
    if (event instanceof TaskReturnedToPersonalEvent) {
      this.returned.set(event.taskId, event.orgId);
    }
    return this.nextRound();
  }

  public onApplicationBootstrap(): void {
    void this.nextRound();
  }

  private nextRound(): Promise<void> {
    this.latest = this.rounds.run().catch((error: unknown) => {
      this.logger.error("a round of conversation uploads failed", {
        err: error,
      });
    });
    return this.latest;
  }

  public async beforeApplicationShutdown(): Promise<void> {
    this.closed = true;
    const { promise: late, resolve } = Promise.withResolvers<void>();
    const timer = setTimeout(resolve, SHUTDOWN_WAIT_MS);
    try {
      await Promise.race([this.latest, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async keep(event: Kept): Promise<void> {
    const owner = await this.ownerOf(event.taskId);
    if (owner === null) {
      return;
    }
    const at = this.clock.now();
    const known = await this.uploads.findOfConversation(
      owner,
      event.conversationId,
    );
    const kept = {
      conversationId: event.conversationId,
      sessionId: event.sessionId,
      taskId: event.taskId,
      file: event.conversationFile,
    };
    const upload =
      known ??
      ConversationUploadAggregate.follow({
        id: uuidV7(at),
        owner,
        kept,
        copyId: uuidV7(at),
        at,
      });
    if (known !== null) {
      known.keptAgain(kept, at);
    }
    await this.uploads.save(upload);
    this.due.set(upload.id, keyOf(owner));
  }

  private async drain(): Promise<void> {
    await this.forgetLeft();
    await this.forgetReturned();
    await this.followMoved();
    await this.keepAll();
    for (const { orgId } of await this.server.connections()) {
      await this.drainOrganisation(orgId);
    }
  }

  private async drainOrganisation(orgId: string): Promise<void> {
    try {
      await this.uploadTo(orgId);
    } catch (error) {
      this.logger.warn(
        "the conversations of an organisation could not be uploaded",
        { orgId, err: error },
      );
    }
  }

  private async uploadTo(orgId: string): Promise<void> {
    const owner = await this.memberOf(orgId);
    if (owner === null) {
      return;
    }
    await this.copies.deleteReturned(owner, () => this.closed);
    if (!(await this.mayUpload(orgId))) {
      return;
    }
    await this.reconcile(owner);
    for (const [id, dueFor] of this.due) {
      if (dueFor !== keyOf(owner)) {
        continue;
      }
      if ((await this.attempt(owner, id)) === "stop") {
        return;
      }
      this.due.delete(id);
    }
  }

  private async forgetLeft(): Promise<void> {
    if (!this.swept && !(await this.server.hasUnreadableSession())) {
      const connections = await this.server.connections();
      await this.uploads.deleteOutside(connections.map(({ orgId }) => orgId));
      const again = await this.sync.returnedTasksInOrganisationAgain();
      again.forEach((taskId) => this.moved.add(taskId));
      this.swept = true;
    }
    for (const orgId of this.left) {
      await this.uploads.deleteOfOrganisation(orgId);
      for (const [id, dueFor] of this.due) {
        if (dueFor.startsWith(`${orgId}/`)) {
          this.due.delete(id);
        }
      }
      for (const key of this.reconciled) {
        if (key.startsWith(`${orgId}/`)) {
          this.reconciled.delete(key);
        }
      }
      this.left.delete(orgId);
    }
  }

  private async forgetReturned(): Promise<void> {
    for (const [taskId, orgId] of this.returned) {
      if ((await this.tasks.sharedOwnerOf(taskId)) === null) {
        await this.uploads.deleteOfTask({ taskId, orgId });
      }
      this.returned.delete(taskId);
    }
  }

  private async followMoved(): Promise<void> {
    for (const taskId of this.moved) {
      this.moved.delete(taskId);
      try {
        for (const conversation of await this.sessions.conversationsOf(
          taskId,
        )) {
          this.kept.push({
            taskId,
            sessionId: conversation.sessionId,
            conversationId: conversation.conversationId,
            conversationFile: conversation.file,
          });
        }
      } catch (error) {
        this.logger.warn(
          "the conversations of a moved task could not be read",
          {
            taskId,
            err: error,
          },
        );
      }
    }
  }

  private async keepAll(): Promise<void> {
    let event = this.kept.at(0);
    while (event !== undefined) {
      try {
        await this.keep(event);
      } catch (error) {
        this.logger.warn("a kept conversation could not be recorded", {
          conversationId: event.conversationId,
          err: error,
        });
      }
      this.kept.shift();
      event = this.kept.at(0);
    }
  }

  private async attempt(
    owner: ConversationUploadOwner,
    id: string,
  ): Promise<Round> {
    try {
      const upload = await this.uploads.getById(id);
      return upload !== null && upload.isFollowing && upload.belongsTo(owner)
        ? await this.upload(upload)
        : "go-on";
    } catch (error) {
      this.logger.warn("a conversation could not be uploaded", {
        uploadId: id,
        err: error,
      });
      return "go-on";
    }
  }

  private async reconcile(owner: ConversationUploadOwner): Promise<void> {
    const key = keyOf(owner);
    if (this.reconciled.has(key)) {
      return;
    }
    const since = new Date(this.clock.now().getTime() - RECONCILE_WITHIN_MS);
    const followed = await this.uploads.findFollowedSince(owner, since);
    for (const upload of followed) {
      this.due.set(upload.id, key);
    }
    this.reconciled.add(key);
  }

  private async upload(upload: ConversationUploadAggregate): Promise<Round> {
    let conflicted = false;
    while (!this.closed && !this.storeFull.has(upload.orgId)) {
      const step = await this.stepOf(upload);
      if (step.kind === "caught-up") {
        return "go-on";
      }
      if (step.kind === "missing") {
        await this.change(upload, (at) => upload.missing(at));
        return "go-on";
      }
      if (step.kind === "too-large") {
        await this.change(upload, (at) => upload.tooLarge(at));
        return "go-on";
      }
      if (step.kind === "rewritten") {
        await this.change(upload, (at) => upload.restart(uuidV7(at), at));
        continue;
      }
      const sent = await this.send(upload, step);
      if (sent === "stop") {
        return "stop";
      }
      if (sent === "settled" || sent === "changed") {
        return "go-on";
      }
      if (sent === "conflict") {
        const again = conflicted;
        conflicted = true;
        await this.change(upload, (at) =>
          again
            ? upload.refuse("conflict", at)
            : upload.restart(uuidV7(at), at),
        );
        if (again) {
          return "go-on";
        }
      }
    }
    return "stop";
  }

  private async stepOf(upload: ConversationUploadAggregate): Promise<Step> {
    const size = await this.files.size(upload.file);
    if (size === null) {
      return { kind: "missing" };
    }
    const tail = this.follow.tailToCheck(upload, size);
    const tailHash =
      tail === null
        ? null
        : this.chunks.hashOf(
            await this.files.read(upload.file, {
              start: tail.start,
              length: tail.end - tail.start,
            }),
          );
    return this.follow.next(upload, { size, tailHash, limits: LIMITS });
  }

  private async send(
    upload: ConversationUploadAggregate,
    { start, end }: ByteRange,
  ): Promise<Sent> {
    if (upload.pendingEnd === null) {
      await this.change(upload, (at) => upload.pending(end, at));
    }
    const tail = this.follow.tailBefore(end);
    const span = { start, end, tailStart: tail.start };
    const chunk = await this.masked.read(upload, span);
    if (chunk === "secrets-unreadable") {
      return "stop";
    }
    if (chunk === "secrets-lost") {
      await this.change(upload, (at) => upload.refuse(chunk, at));
      return "settled";
    }
    if (chunk === "changed" || chunk === "undated") {
      return "changed";
    }
    const answer = await this.delivery.deliver(upload, {
      start,
      raw: chunk.raw,
    });
    if (answer === "never-shared") {
      await this.uploads.delete(upload);
      return "settled";
    }
    if (answer === "task-elsewhere") {
      return "settled";
    }
    if (answer === "stored") {
      const hash = this.chunks.hashOf(chunk.tail);
      await this.change(upload, (at) =>
        upload.stored({ end, tail: { start: tail.start, hash } }, at),
      );
      return "again";
    }
    if (answer === "server-away") {
      return "stop";
    }
    if (answer === "conflict") {
      return answer;
    }
    if (answer === "store-full") {
      this.storeFull.add(upload.orgId);
      this.logger.warn(
        "the server keeps no more conversations until it is checked again",
        { orgId: upload.orgId },
      );
      return "stop";
    }
    await this.change(upload, (at) =>
      answer === "too-large" ? upload.tooLarge(at) : upload.refuse(answer, at),
    );
    return "settled";
  }

  private async change(
    upload: ConversationUploadAggregate,
    apply: (at: Date) => void,
  ): Promise<void> {
    apply(this.clock.now());
    await this.uploads.save(upload);
  }

  private async mayUpload(orgId: string): Promise<boolean> {
    return (
      !this.closed &&
      !this.storeFull.has(orgId) &&
      (await this.server.connection(orgId))?.link === "reachable" &&
      this.server.offers(orgId, CONVERSATIONS_FEATURE)
    );
  }

  private async ownerOf(
    taskId: string,
  ): Promise<ConversationUploadOwner | null> {
    const task = await this.tasks.sharedOwnerOf(taskId);
    return task === null ? null : this.memberOf(task.orgId);
  }

  private async memberOf(
    orgId: string,
  ): Promise<ConversationUploadOwner | null> {
    const membership = await this.server.membership(orgId);
    return membership === null
      ? null
      : { orgId: membership.organisationId, owner: membership.memberId };
  }
}
