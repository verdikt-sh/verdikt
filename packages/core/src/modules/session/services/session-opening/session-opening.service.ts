import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { SessionStartDomainService } from "@repo/core/modules/session/domain/services/session-start/session-start.domain-service";
import {
  type LockedFolders,
  type NewSessionInput,
  NO_LOCKED_FOLDER,
} from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import type {
  FirstStart,
  SessionState,
  StepSessionInput,
  StepStart,
  TurnedSession,
} from "@repo/core/modules/session/domain/session/session.types";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionProgramService } from "@repo/core/modules/session/services/session-program/session-program.service";
import { SessionTitleService } from "@repo/core/modules/session/services/session-title/session-title.service";
import {
  type SessionView,
  SessionViewService,
} from "@repo/core/modules/session/services/session-view/session-view.service";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";

@Injectable()
export class SessionOpeningService {
  private readonly logger: LoggerPort;
  private locks: LockedFolders = NO_LOCKED_FOLDER;

  public constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    private readonly sessionStart: SessionStartDomainService,
    private readonly clock: ClockService,
    private readonly writer: SessionWriteService,
    private readonly conversations: SessionConversationService,
    private readonly programs: SessionProgramService,
    private readonly titles: SessionTitleService,
    private readonly views: SessionViewService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session" });
  }

  public get folders(): LockedFolders {
    return this.locks;
  }

  public async turnEveryOff(): Promise<void> {
    try {
      await this.sessions.turnEveryOff(this.clock.now());
    } catch (error) {
      this.logger.error("the sessions left on could not be turned off", {
        err: error,
      });
    }
  }

  public lockWith(locks: LockedFolders): void {
    this.locks = locks;
  }

  public async create(
    session: NewSessionInput,
    step: StepStart | null,
  ): Promise<SessionView> {
    if ((await this.sessions.getById(session.id)) !== null) {
      throw new ArgumentInvalidException("a session already has this id");
    }
    await this.refuseIfLocked(session.taskId);
    const created = SessionAggregate.create({
      ...session,
      conversationId: randomUUID(),
      at: this.clock.now(),
    });
    if (step !== null) {
      await this.conversations.prepareStep(created, step);
    }
    await this.writer.add(created, () => this.refuseIfLocked(created.taskId));
    this.titles.ask(created, session.taskTitled).catch((error: unknown) => {
      this.logger.warn("the short title of a session could not be written", {
        sessionId: created.id,
        err: error,
      });
    });
    return this.views.viewOf(created, created);
  }

  public async startStep(
    fromSessionId: string,
    { sessionId, step, laneId = null }: StepSessionInput,
  ): Promise<SessionView> {
    const from = await this.writer.found(fromSessionId);
    const created = await this.create(
      {
        id: sessionId,
        taskId: from.taskId,
        laneId,
        prompt: step.prompt,
        model: step.model,
        effort: step.effort,
        permissionMode: from.permissionMode,
        fastMode: from.fastMode,
      },
      step,
    );
    await this.programs.turnOff(fromSessionId).catch((error: unknown) => {
      this.logger.warn("the session of the previous step stays on", {
        sessionId: fromSessionId,
        err: error,
      });
    });
    return created;
  }

  public async turn(id: string, state: SessionState): Promise<TurnedSession> {
    if (state === "off") {
      return this.programs.turnOff(id);
    }
    const session = await this.writer.run(id, async (queued) => {
      await this.refuseIfLocked((await this.writer.found(id)).taskId);
      await this.conversations.requireKept(id);
      return this.writer.write(queued, (found, at) => found.turn("on", at));
    });
    return { taskId: session.taskId, gone: false };
  }

  public async firstStartOf(sessionId: string): Promise<FirstStart> {
    const session = await this.sessions.getById(sessionId);
    if (
      session?.awaitsFirstStart() !== true ||
      this.programs.isLive(sessionId)
    ) {
      return "none";
    }
    return session.isOn() ? "awaited" : "turned-off";
  }

  public async continueStep(sessionId: string, prompt: string): Promise<void> {
    await this.programs.turnOff(sessionId);
    await this.writer.run(sessionId, async (queued) => {
      await this.refuseIfLocked((await this.writer.found(sessionId)).taskId);
      await this.conversations.requireKept(sessionId);
      await this.writer.write(queued, (found, at) => {
        found.continueStep(prompt, at);
        return true;
      });
    });
  }

  private async refuseIfLocked(taskId: string): Promise<void> {
    this.sessionStart.refuseIfRefused(taskId, await this.locks.lockOf(taskId));
  }
}
