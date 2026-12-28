import { basename, dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type { AccountConversations } from "@repo/core/modules/agent-account/agent-account.service";
import type { AgentConversation } from "@repo/core/modules/agent-provider/agent-provider.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import {
  CONVERSATION_STORE_PORT,
  type ConversationPlace,
  type ConversationStorePort,
  type PutBackConversation,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { ConversationChainDomainService } from "@repo/core/modules/session/domain/services/conversation-chain/conversation-chain.domain-service";
import { ConversationFileDomainService } from "@repo/core/modules/session/domain/services/conversation-file/conversation-file.domain-service";
import { ConversationKeptEvent } from "@repo/core/modules/session/domain/session/conversation-kept.event";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import {
  SessionAlreadyRunningException,
  SessionConversationNotFoundException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import type {
  SessionConversation,
  StepStart,
} from "@repo/core/modules/session/domain/session/session.types";
import {
  type QueuedSession,
  SessionWriteService,
} from "@repo/core/modules/session/services/session-write/session-write.service";

const COPY_EVERY_MS = 5 * 60 * 1000;
const SEPARATOR = "/";

interface Followed {
  taskId: string;
  place: ConversationPlace;
}

interface Copying {
  done: Promise<void>;
  again: Followed | null;
}

function takeAgain(copying: Copying): Followed | null {
  const { again } = copying;
  copying.again = null;
  return again;
}

@Injectable()
export class SessionConversationService {
  private readonly logger: LoggerPort;
  private readonly places = new Map<string, Followed>();
  private readonly copiedAt = new Map<string, number>();
  private readonly copying = new Map<string, Copying>();
  private readonly missing = new Set<string>();
  private readonly homes = new Map<string, AccountConversations>();
  private quitting = false;

  public constructor(
    @Inject(CONVERSATION_STORE_PORT)
    private readonly store: ConversationStorePort,
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    private readonly files: ConversationFileDomainService,
    private readonly chain: ConversationChainDomainService,
    private readonly writer: SessionWriteService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly processes: ProcessService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-conversation" });
  }

  public async located(
    queued: QueuedSession,
    {
      taskId,
      place: told,
      conversation,
    }: Followed & { conversation: AgentConversation },
  ): Promise<void> {
    const { sessionId } = queued;
    const home = this.homeOf(sessionId, conversation);
    const place = { ...told, file: this.fileIn(home, told.file) };
    const known = this.places.get(sessionId)?.place ?? null;
    if (
      known?.file === place.file &&
      known.conversationId === place.conversationId
    ) {
      return;
    }
    try {
      if (!(await this.isAccepted(place, { home, conversation }))) {
        this.logger.warn(
          "a conversation file outside the folder of its agent was ignored",
          {
            sessionId,
            file: place.file,
          },
        );
        return;
      }
      this.places.set(sessionId, { taskId, place });
      await this.writer.write(queued, (session, at) =>
        session.locate(place.file, at),
      );
    } catch (error) {
      this.logger.warn("the conversation file of a session was not kept", {
        sessionId,
        err: error,
      });
    }
  }

  public async conversationsOf(taskId: string): Promise<SessionConversation[]> {
    const sessions = await this.sessions.findEveryByTasks([taskId]);
    return sessions.flatMap((session) =>
      session.conversationFile === null
        ? []
        : [
            {
              sessionId: session.id,
              conversationId: session.conversationId,
              file: session.conversationFile,
              begunAt: this.chain.begunAt(session, sessions),
            },
          ],
    );
  }

  public replied(sessionId: string): void {
    const followed = this.places.get(sessionId) ?? null;
    const copiedAt = this.copiedAt.get(sessionId) ?? null;
    if (
      followed !== null &&
      (copiedAt === null ||
        this.clock.now().getTime() - copiedAt >= COPY_EVERY_MS)
    ) {
      this.copy(sessionId, followed);
    }
  }

  public stopped(sessionId: string): void {
    const followed = this.places.get(sessionId) ?? null;
    if (followed === null) {
      return;
    }
    this.places.delete(sessionId);
    this.copy(sessionId, followed);
  }

  public async followAccount(
    queued: QueuedSession,
    home: AccountConversations,
  ): Promise<void> {
    const { sessionId } = queued;
    this.homes.set(sessionId, home);
    const session = await this.writer.found(sessionId);
    const holder = await this.holderOf(session);
    const file = holder?.conversationFile ?? null;
    if (holder === null || file === null || (await this.isIn(home, file))) {
      return;
    }
    if (!(await this.ready(holder))) {
      return;
    }
    const { conversationId } = holder;
    const carried = join(home.folder, basename(dirname(file)), basename(file));
    await this.store.carry(
      { conversationId, file },
      { conversationId, file: carried },
    );
    this.logger.info("a conversation followed its session to another account", {
      sessionId,
    });
    if (session.started) {
      await this.writer.write(queued, (found, at) => found.locate(carried, at));
    }
  }

  public async requireKept(sessionId: string): Promise<void> {
    const session = await this.writer.found(sessionId);
    if (this.isToResume(session)) {
      await this.requireReady(session);
    }
  }

  public async prepareStep(
    created: SessionAggregate,
    step: StepStart,
  ): Promise<void> {
    created.prepareStep(step, this.clock.now());
    const { conversation } = step;
    if (conversation.kind === "new") {
      return;
    }
    const earlier = await this.sessions.getById(conversation.sessionId);
    if (earlier === null) {
      throw new SessionConversationNotFoundException(
        "the session a step goes on from is gone",
        { metadata: { sessionId: conversation.sessionId } },
      );
    }
    if (earlier.taskId !== created.taskId) {
      throw new ArgumentInvalidException(
        "the conversation a step goes on from is not one of a session of its task",
      );
    }
    await this.requireReady(earlier);
    created.resumeConversation(
      { kind: conversation.kind, conversationId: earlier.conversationId },
      this.clock.now(),
    );
  }

  public async requireStartable(session: SessionAggregate): Promise<void> {
    const sharing = await this.sessions.findEveryByTasks([session.taskId]);
    const running = sharing.find(
      (other) =>
        other.conversationId === session.conversationId &&
        this.processes.isOwnerLive({ kind: "session", id: other.id }),
    );
    if (running !== undefined) {
      throw new SessionAlreadyRunningException(
        "a claude of this session's conversation is still running",
        { metadata: { sessionId: session.id, runningSessionId: running.id } },
      );
    }
    await this.requireReady(session);
  }

  public async requireReady(session: SessionAggregate): Promise<void> {
    if (session.started && !(await this.ready(session))) {
      this.missing.add(session.id);
      throw new SessionConversationNotFoundException(
        "the conversation of this session is gone and no copy of it is kept",
        { metadata: { sessionId: session.id } },
      );
    }
  }

  public async ready(session: SessionAggregate): Promise<boolean> {
    const file = session.conversationFile;
    if (file === null) {
      return true;
    }
    await this.copying.get(session.id)?.done;
    const verdict = await this.putBack(session, {
      conversationId: session.conversationId,
      file,
    });
    if (verdict === "no-copy") {
      return false;
    }
    this.missing.delete(session.id);
    return true;
  }

  public async continuable(sessionId: string): Promise<boolean> {
    const session = await this.sessions.getById(sessionId);
    return (
      session !== null &&
      session.conversationFile !== null &&
      (await this.ready(session))
    );
  }

  public isMissing(sessionId: string): boolean {
    return this.missing.has(sessionId);
  }

  public forgetMissing(sessionId: string): void {
    this.missing.delete(sessionId);
  }

  public async isHere(
    sessionId: string,
    place: ConversationPlace,
  ): Promise<boolean> {
    await this.copying.get(sessionId)?.done;
    return (await this.store.held(new Map([[sessionId, place]]))).has(
      sessionId,
    );
  }

  public isToResume(session: SessionAggregate): boolean {
    return !(
      session.isOn() ||
      session.isArchived() ||
      this.processes.isOwnerLive({ kind: "session", id: session.id })
    );
  }

  public async quit(timeoutMs: number): Promise<void> {
    this.quitting = true;
    for (const [sessionId, followed] of this.places) {
      this.copy(sessionId, followed);
    }
    const copies = [...this.copying.values()].map((copying) => copying.done);
    if (copies.length === 0) {
      return;
    }
    const { promise: late, resolve } = Promise.withResolvers<void>();
    const timer = setTimeout(resolve, timeoutMs);
    try {
      await Promise.race([Promise.all(copies), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async putBack(
    session: SessionAggregate,
    place: ConversationPlace,
  ): Promise<PutBackConversation> {
    try {
      const verdict = await this.store.putBack(session.id, place);
      if (verdict === "put-back") {
        this.logger.info(
          "a conversation Claude Code had cleared was put back",
          {
            sessionId: session.id,
          },
        );
      }
      return verdict;
    } catch (error) {
      this.logger.error("a conversation could not be put back", {
        sessionId: session.id,
        err: error,
      });
      return "no-copy";
    }
  }

  private copy(sessionId: string, followed: Followed): void {
    const running = this.copying.get(sessionId) ?? null;
    if (running !== null) {
      running.again = followed;
      return;
    }
    const copying: Copying = { done: Promise.resolve(), again: null };
    this.copying.set(sessionId, copying);
    copying.done = this.copyInTurn(sessionId, { followed, copying });
  }

  private async copyInTurn(
    sessionId: string,
    { followed, copying }: { followed: Followed; copying: Copying },
  ): Promise<void> {
    let next: Followed | null = followed;
    while (next !== null) {
      await this.keep(sessionId, next);
      next = takeAgain(copying);
    }
    this.copying.delete(sessionId);
  }

  private async keep(
    sessionId: string,
    { taskId, place }: Followed,
  ): Promise<void> {
    const at = this.clock.now();
    try {
      const kept = await this.store.keep(sessionId, { place, at });
      if (kept === "kept" || kept === "unchanged") {
        this.copiedAt.set(sessionId, at.getTime());
        if (kept === "kept" && !this.quitting) {
          this.events.publish(
            new ConversationKeptEvent(
              taskId,
              sessionId,
              place.conversationId,
              place.file,
            ),
          );
        }
      } else {
        this.logger.warn("the conversation of a session was not copied", {
          sessionId,
          reason: kept,
        });
      }
    } catch (error) {
      this.logger.error("the conversation of a session could not be copied", {
        sessionId,
        err: error,
      });
    }
  }

  private async holderOf(
    session: SessionAggregate,
  ): Promise<SessionAggregate | null> {
    const resumed = session.started
      ? session.conversationId
      : session.resumedConversationId;
    if (resumed === null) {
      return null;
    }
    const sharing = await this.sessions.findEveryByTasks([session.taskId]);
    return (
      sharing
        .filter(
          (other) =>
            other.conversationId === resumed && other.conversationFile !== null,
        )
        .toSorted(
          (one, other) =>
            other.lastActiveAt.getTime() - one.lastActiveAt.getTime(),
        )[0] ?? null
    );
  }

  private async isIn(
    home: AccountConversations,
    file: string,
  ): Promise<boolean> {
    const real = await this.store.realPath(home.folder);
    return [home.folder, home.seenAs, real].some(
      (folder) => folder !== null && file.startsWith(join(folder, SEPARATOR)),
    );
  }

  private fileIn(home: AccountConversations, file: string): string {
    const seen = join(home.seenAs, SEPARATOR);
    return file.startsWith(seen)
      ? join(home.folder, file.slice(seen.length))
      : file;
  }

  private async isAccepted(
    { conversationId, file }: ConversationPlace,
    {
      home: { folder },
      conversation,
    }: { home: AccountConversations; conversation: AgentConversation },
  ): Promise<boolean> {
    const real = await this.store.realPath(folder);
    return this.files.accepts(file, {
      folders: real === null || real === folder ? [folder] : [folder, real],
      isNamed: (inside) => conversation.isNamed(inside, conversationId),
    });
  }

  private homeOf(
    sessionId: string,
    conversation: AgentConversation,
  ): AccountConversations {
    const home = this.homes.get(sessionId) ?? null;
    if (home !== null) {
      return home;
    }
    const folder = conversation.folder();
    return { folder, seenAs: folder };
  }
}
