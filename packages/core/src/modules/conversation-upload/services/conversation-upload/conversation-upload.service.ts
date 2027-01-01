import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ClosableRun } from "@repo/core/libs/async/closable-run";
import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import type { ClockTimer } from "@repo/core/modules/clock/adapters/clock/clock.port";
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
import { ConversationPastService } from "@repo/core/modules/conversation-upload/services/conversation-past/conversation-past.service";
import {
  ConversationSendService,
  type Round,
  type SendPace,
} from "@repo/core/modules/conversation-upload/services/conversation-send/conversation-send.service";
import { CopyDeletionService } from "@repo/core/modules/conversation-upload/services/copy-deletion/copy-deletion.service";
import { PastSendService } from "@repo/core/modules/conversation-upload/services/past-send/past-send.service";
import { ServerRoomService } from "@repo/core/modules/conversation-upload/services/server-room/server-room.service";
import { SideUploadService } from "@repo/core/modules/conversation-upload/services/side-upload/side-upload.service";
import {
  type WantedConversation,
  WantedSendService,
} from "@repo/core/modules/conversation-upload/services/wanted-send/wanted-send.service";
import {
  DeviceStorageService,
  type HeldAmount,
} from "@repo/core/modules/device-storage/device-storage.service";
import { SendingChangedEvent } from "@repo/core/modules/device-storage/domain/sending-state/sending-changed.event";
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
import { CONVERSATIONS_FEATURE } from "@repo/server-contract/protocol";

const RECONCILE_WITHIN_MS = 30 * 24 * 60 * 60 * 1000;

const PAST_EVERY_MS = 2000;

const SHUTDOWN_WAIT_MS = 5000;

type UploadEvent =
  | ConversationKeptEvent
  | ServerStateChangedEvent
  | ServerCheckedEvent
  | SendingChangedEvent
  | OrganisationLeftEvent
  | ReturnEndedEvent
  | TaskMovedToOrganisationEvent
  | TaskReturnedToPersonalEvent;

type Kept = Pick<
  ConversationKeptEvent,
  "conversationFile" | "conversationId" | "sessionId" | "taskId"
>;

function keyOf({ orgId, owner }: ConversationUploadOwner): string {
  return `${orgId}/${owner}`;
}

@EventsHandler(
  ConversationKeptEvent,
  ServerStateChangedEvent,
  ServerCheckedEvent,
  SendingChangedEvent,
  OrganisationLeftEvent,
  ReturnEndedEvent,
  TaskMovedToOrganisationEvent,
  TaskReturnedToPersonalEvent,
)
@Injectable()
export class ConversationUploadService
  implements IEventHandler<UploadEvent>, OnModuleInit
{
  private readonly logger: LoggerPort;
  private readonly rounds = new ClosableRun({
    work: () => this.drain(),
    onFailure: (error) => {
      this.logger.error("a round of conversation uploads failed", {
        err: error,
      });
    },
  });
  private readonly kept: Kept[] = [];
  private readonly moved = new Set<string>();
  private readonly due = new Map<string, string>();
  private readonly reconciled = new Set<string>();
  private readonly restarting = new Set<string>();
  private readonly left = new Set<string>();
  private readonly returned = new Map<string, string>();
  private swept = false;
  private readonly pace: SendPace = {
    stops: () => this.rounds.isClosed,
    asked: () => {},
  };
  private pastTimer: ClockTimer | null = null;

  public constructor(
    @Inject(CONVERSATION_UPLOAD_REPOSITORY)
    private readonly uploads: ConversationUploadRepositoryPort,
    @Inject(CONVERSATION_FILE_PORT)
    private readonly files: ConversationFilePort,
    private readonly server: ServerService,
    private readonly tasks: TaskService,
    private readonly sessions: SessionService,
    private readonly clock: ClockService,
    private readonly copies: CopyDeletionService,
    private readonly sides: SideUploadService,
    private readonly sync: SyncService,
    private readonly storage: DeviceStorageService,
    private readonly past: ConversationPastService,
    private readonly pasts: PastSendService,
    private readonly sending: ConversationSendService,
    private readonly room: ServerRoomService,
    private readonly wanted: WantedSendService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-upload" });
  }

  public onModuleInit(): void {
    this.storage.holdWith({
      kind: "conversations",
      held: (orgId) => this.waiting(orgId),
    });
  }

  public handle(event: UploadEvent): Promise<void> {
    if (this.rounds.isClosed) {
      return Promise.resolve();
    }
    if (event instanceof ConversationKeptEvent) {
      this.kept.push(event);
    }
    if (event instanceof OrganisationLeftEvent) {
      this.left.add(event.orgId);
    }
    if (event instanceof ServerCheckedEvent) {
      this.room.checked(event.orgId);
    }
    if (event instanceof TaskMovedToOrganisationEvent) {
      this.moved.add(event.taskId);
    }
    if (event instanceof TaskReturnedToPersonalEvent) {
      this.returned.set(event.taskId, event.orgId);
    }
    return this.rounds.run();
  }

  public sendAgain(uploadId: string): Promise<void> {
    this.restarting.add(uploadId);
    return this.rounds.run();
  }

  public sendWanted(wanted: WantedConversation): Promise<void> {
    this.wanted.want(wanted);
    return this.rounds.run();
  }

  public onApplicationBootstrap(): void {
    void this.rounds.run();
  }

  public async beforeApplicationShutdown(): Promise<void> {
    this.pastTimer?.cancel();
    this.pastTimer = null;
    await this.rounds.close(SHUTDOWN_WAIT_MS);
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
    await this.restart();
    const orgIds = (await this.server.connections()).map(({ orgId }) => orgId);
    for (const orgId of orgIds) {
      await this.drainOrganisation(orgId);
    }
    const past = await this.sides.drain(orgIds, {
      isClosed: () => this.rounds.isClosed,
      isInterrupted: () => this.kept.length > 0,
    });
    if (past === "more") {
      this.sendPastLater();
    }
  }

  private async restart(): Promise<void> {
    for (const id of this.restarting) {
      this.restarting.delete(id);
      const upload = await this.uploads.getById(id);
      if (
        upload?.isFollowing === true &&
        (await this.files.size(upload.file)) !== null
      ) {
        this.sides.restarted(upload);
        await this.sending.change(upload, (at) =>
          upload.restart(uuidV7(at), at),
        );
        this.due.set(id, keyOf(upload));
      }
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
    await this.copies.deleteReturned(owner, () => this.rounds.isClosed);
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
    const turn = {
      isClosed: () => this.rounds.isClosed,
      isInterrupted: () => this.kept.length > 0,
    };
    const wanted = await this.wanted.send(owner, turn);
    const past = await this.pasts.send(owner, turn);
    if (wanted === "more" || past === "more") {
      this.sendPastLater();
    }
  }

  private sendPastLater(): void {
    if (this.pastTimer !== null || this.rounds.isClosed) {
      return;
    }
    const at = new Date(this.clock.now().getTime() + PAST_EVERY_MS);
    this.pastTimer = this.clock.timer(at, () => {
      this.pastTimer = null;
      void this.rounds.run();
    });
  }

  private async waiting(orgId: string): Promise<HeldAmount> {
    const owner = await this.memberOf(orgId);
    if (owner === null) {
      return { count: 0, bytes: 0 };
    }
    const left = await inBatches(
      await this.uploads.findFollowedSince(owner, new Date(0)),
      {
        size: FILE_READS_AT_ONCE,
        map: async ({ file, offset }) =>
          ((await this.files.size(file).catch(() => null)) ?? 0) - offset,
      },
    );
    const waiting = left.filter((bytes) => bytes > 0);
    return {
      count: waiting.length,
      bytes: waiting.reduce((sum, bytes) => sum + bytes, 0),
    };
  }

  private async forgetLeft(): Promise<void> {
    if (!this.swept && !(await this.server.hasUnreadableSession())) {
      const connections = await this.server.connections();
      await this.uploads.deleteOutside(connections.map(({ orgId }) => orgId));
      await this.past.removeEveryUnpacked();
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
        ? await this.sending.send(upload, this.pace)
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

  private async mayUpload(orgId: string): Promise<boolean> {
    return (
      !this.rounds.isClosed &&
      (await this.server.connection(orgId))?.link === "reachable" &&
      this.server.offers(orgId, CONVERSATIONS_FEATURE) &&
      (await this.room.takes(orgId, "conversations"))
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
