import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { leaveOnceConfirmed } from "@repo/core/libs/fs/leave-once-confirmed";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import {
  type BroughtConversation,
  CONVERSATION_STORE_PORT,
  type ConversationStorePort,
  type HeldOfProven,
  type ProvenFile,
  type ProvenPutBack,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { ConversationCameBackEvent } from "@repo/core/modules/session/domain/session/conversation-came-back.event";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { ConversationHomeService } from "@repo/core/modules/session/services/conversation-home/conversation-home.service";
import { ConversationQueueService } from "@repo/core/modules/session/services/conversation-queue/conversation-queue.service";

export interface LeavingFacts {
  taskId: string;
  conversationId: string;
  sharedWith: string[];
  isRunning: boolean;
  continuesFromServer: boolean;
}

export interface LeavingInput<Refusal> {
  leavingId: string;
  copy: string;
  withAgentFiles: boolean;
  confirm: (agentFiles: "kept" | "removed") => Promise<Refusal | null>;
}

@Injectable()
export class SessionLeavingService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(CONVERSATION_STORE_PORT)
    private readonly store: ConversationStorePort,
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    private readonly homes: ConversationHomeService,
    private readonly queue: ConversationQueueService,
    private readonly processes: ProcessService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-leaving" });
  }

  public async factsOf(sessionId: string): Promise<LeavingFacts | null> {
    const session = await this.sessions.getById(sessionId);
    if (session === null) {
      return null;
    }
    const sharing = await this.sharingWith(session);
    return {
      taskId: session.taskId,
      conversationId: session.conversationId,
      sharedWith: sharing.map(({ id }) => id),
      isRunning: this.areRunning([session, ...sharing]),
      continuesFromServer: this.homes.continuesFromServer(session),
    };
  }

  public async holds(
    sessionId: string,
    files: readonly ProvenFile[],
  ): Promise<HeldOfProven> {
    const session = await this.sessions.getById(sessionId);
    const place = session === null ? null : this.homes.placeOf(session);
    return place === null
      ? "nothing"
      : this.store.leaving.holds({ place, files });
  }

  public async putProvenBack(
    sessionId: string,
    {
      brought,
      files,
    }: { brought: BroughtConversation; files: readonly ProvenFile[] },
  ): Promise<ProvenPutBack | { kind: "open" }> {
    const session = await this.sessions.getById(sessionId);
    const place = session === null ? null : this.homes.placeOf(session);
    if (session === null || place === null) {
      return { kind: "incomplete" };
    }
    return this.queue.apart(session.conversationId, async () => {
      const sharing = await this.sharingWith(session);
      if (this.areRunning([session, ...sharing])) {
        return { kind: "open" };
      }
      const put = await this.store.leaving.putProvenBack(brought, {
        place,
        files,
      });
      if (put.kind === "put-back") {
        this.events.publish(
          new ConversationCameBackEvent(session.taskId, sessionId),
        );
      }
      return put;
    });
  }

  public async takeAway<Refusal>(
    sessionId: string,
    { leavingId, copy, withAgentFiles, confirm }: LeavingInput<Refusal>,
  ): Promise<Refusal | "cannot-set-aside" | "changed" | "open" | null> {
    const session = await this.sessions.getById(sessionId);
    if (session === null) {
      return "changed";
    }
    return this.queue.apart(session.conversationId, async () => {
      const sharing = await this.sharingWith(session);
      if (this.areRunning([session, ...sharing])) {
        return "open";
      }
      const place = this.homes.placeOf(session);
      const removes =
        withAgentFiles &&
        place !== null &&
        sharing.every((other) => other.isArchived());
      return leaveOnceConfirmed<Refusal>(
        {
          setAside: () =>
            this.store.leaving.setAside(sessionId, {
              leavingId,
              copy,
              place: removes ? place : null,
            }),
          putBack: () => this.store.leaving.putBack(leavingId),
          drop: () => this.store.leaving.drop(leavingId),
        },
        {
          confirm: () => confirm(removes ? "removed" : "kept"),
          stuck: (err) => {
            this.logger.warn(
              "the files of a conversation could not be set aside",
              { sessionId, err },
            );
          },
        },
      );
    });
  }

  public putBack(leavingId: string): Promise<void> {
    return this.store.leaving.putBack(leavingId);
  }

  public drop(leavingId: string): Promise<void> {
    return this.store.leaving.drop(leavingId);
  }

  private async sharingWith({
    id,
    conversationId,
  }: SessionAggregate): Promise<SessionAggregate[]> {
    const sharing = await this.sessions.findByConversations([conversationId]);
    return sharing.filter((other) => other.id !== id);
  }

  private areRunning(sessions: readonly SessionAggregate[]): boolean {
    return sessions.some(
      (session) =>
        session.isOn() ||
        this.processes.isOwnerLive({ kind: "session", id: session.id }),
    );
  }
}
