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
  type FollowStep,
} from "@repo/core/modules/conversation-upload/domain/services/conversation-follow/conversation-follow.domain-service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { SentConversationChunk } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import {
  ServerAppTooOldException,
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import { ConversationKeptEvent } from "@repo/core/modules/session/domain/session/conversation-kept.event";
import { CONVERSATIONS_FEATURE } from "@repo/server-contract/protocol";

const RECONCILE_WITHIN_MS = 30 * 24 * 60 * 60 * 1000;

const SHUTDOWN_WAIT_MS = 5000;

const SERVER_WIDE = [
  ServerUnreachableException,
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
  ServerAppTooOldException,
  ServerTooOldException,
];

type UploadEvent =
  | ConversationKeptEvent
  | ServerStateChangedEvent
  | ServerCheckedEvent;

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
)
@Injectable()
export class ConversationUploadService implements IEventHandler<UploadEvent> {
  private readonly logger: LoggerPort;
  private readonly rounds = new CoalescedRun(() => this.drain());
  private readonly kept: ConversationKeptEvent[] = [];
  private readonly due = new Set<string>();
  private readonly reconciled = new Set<string>();
  private storeFull = false;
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
    private readonly clock: ClockService,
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

  private async keep(
    owner: ConversationUploadOwner,
    event: ConversationKeptEvent,
  ): Promise<void> {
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
    this.due.add(upload.id);
  }

  private async drain(): Promise<void> {
    const owner = await this.ownerOf();
    if (owner === null) {
      this.forgetKeptWhileSolo();
      return;
    }
    await this.keepAll(owner);
    if (!this.mayUpload()) {
      return;
    }
    await this.reconcile(owner);
    for (const id of this.due) {
      if ((await this.attempt(owner, id)) === "stop") {
        return;
      }
      this.due.delete(id);
    }
  }

  private forgetKeptWhileSolo(): void {
    this.kept.length = 0;
  }

  private async keepAll(owner: ConversationUploadOwner): Promise<void> {
    let event = this.kept.at(0);
    while (event !== undefined) {
      try {
        await this.keep(owner, event);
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
      this.due.add(upload.id);
    }
    this.reconciled.add(key);
  }

  private async upload(upload: ConversationUploadAggregate): Promise<Round> {
    let conflicted = false;
    while (!this.closed && !this.storeFull) {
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
    return this.follow.next(upload, { size, tailHash });
  }

  private async send(
    upload: ConversationUploadAggregate,
    { start, end }: ByteRange,
  ): Promise<Sent> {
    if (upload.pendingEnd === null) {
      await this.change(upload, (at) => upload.pending(end, at));
    }
    const tail = this.follow.tailBefore(end);
    const from = Math.min(start, tail.start);
    const bytes = await this.files.read(upload.file, {
      start: from,
      length: end - from,
    });
    if (bytes.length < end - from) {
      this.logger.info("a conversation file changed while it was read", {
        conversationId: upload.conversationId,
      });
      return "changed";
    }
    const answer = await this.answerTo(upload, {
      start,
      raw: bytes.subarray(start - from),
    });
    if (answer === "stored") {
      const hash = this.chunks.hashOf(bytes.subarray(tail.start - from));
      await this.change(upload, (at) =>
        upload.stored({ end, tail: { start: tail.start, hash } }, at),
      );
      return "again";
    }
    if (answer === null || answer === "conflict") {
      return answer ?? "stop";
    }
    if (answer === "store-full") {
      this.storeFull = true;
      this.logger.warn(
        "the server keeps no more conversations until the app starts again",
      );
      return "stop";
    }
    await this.change(upload, (at) =>
      answer === "too-large" ? upload.tooLarge(at) : upload.refuse(answer, at),
    );
    return "settled";
  }

  private async answerTo(
    upload: ConversationUploadAggregate,
    { start, raw }: { start: number; raw: Uint8Array },
  ): Promise<SentConversationChunk | null> {
    const packed = await this.chunks.pack(raw);
    try {
      return await this.server.putConversationChunk({
        copyId: upload.copyId,
        conversationId: upload.conversationId,
        sessionId: upload.sessionId,
        taskId: upload.taskId,
        seq: upload.nextSeq,
        start,
        ...packed,
      });
    } catch (error) {
      if (!SERVER_WIDE.some((exception) => error instanceof exception)) {
        throw error;
      }
      this.logger.info("a conversation upload waits for the server", {
        conversationId: upload.conversationId,
        err: error,
      });
      return null;
    }
  }

  private async change(
    upload: ConversationUploadAggregate,
    apply: (at: Date) => void,
  ): Promise<void> {
    apply(this.clock.now());
    await this.uploads.save(upload);
  }

  private mayUpload(): boolean {
    return (
      !this.closed &&
      !this.storeFull &&
      this.server.link() === "reachable" &&
      this.server.offers(CONVERSATIONS_FEATURE)
    );
  }

  private async ownerOf(): Promise<ConversationUploadOwner | null> {
    const membership = await this.server.membership();
    return membership === null
      ? null
      : { orgId: membership.organisationId, owner: membership.memberId };
  }
}
