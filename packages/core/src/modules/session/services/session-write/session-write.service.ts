import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { SessionOffException } from "@repo/core/modules/session/domain/session/session.exceptions";

export type SessionChange = (session: SessionAggregate, at: Date) => boolean;

export interface SessionPlace {
  taskId: string;
  sessionId: string;
}

export interface QueuedSession {
  readonly sessionId: string;
}

@Injectable()
export class SessionWriteService {
  private readonly queue = new KeyedQueue();
  private readonly held = new WeakSet<QueuedSession>();

  public constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    private readonly clock: ClockService,
  ) {}

  public run<T>(
    sessionId: string,
    work: (queued: QueuedSession) => Promise<T>,
  ): Promise<T> {
    return this.queue.run(sessionId, async () => {
      const queued: QueuedSession = { sessionId };
      this.held.add(queued);
      try {
        return await work(queued);
      } finally {
        this.held.delete(queued);
      }
    });
  }

  public add(
    session: SessionAggregate,
    stillAllowed: () => Promise<void>,
  ): Promise<void> {
    return this.run(session.id, async () => {
      await this.sessions.save(session);
      try {
        await stillAllowed();
      } catch (error) {
        await this.sessions.delete(session);
        throw error;
      }
    });
  }

  public async unstartedTaskIds(): Promise<string[]> {
    return (await this.sessions.findNeverStarted()).map(({ taskId }) => taskId);
  }

  public async forgetUnstarted(taskId: string): Promise<void> {
    const unstarted = await this.sessions.findNeverStarted();
    for (const session of unstarted) {
      if (session.taskId === taskId) {
        await this.sessions.delete(session);
      }
    }
  }

  public async eachOf(
    taskId: string,
    work: (sessionId: string) => Promise<unknown>,
  ): Promise<void> {
    const sessions = await this.sessions.findByTasks([taskId]);
    await Promise.all(
      sessions.map(async ({ id }) => {
        try {
          await work(id);
        } catch (error) {
          if ((await this.sessions.getById(id)) !== null) {
            throw error;
          }
        }
      }),
    );
  }

  public change(
    sessionId: string,
    change: SessionChange,
  ): Promise<SessionAggregate> {
    return this.run(sessionId, (queued) => this.write(queued, change));
  }

  public restore({
    taskId,
    sessionId,
  }: SessionPlace): Promise<SessionAggregate> {
    return this.change(sessionId, (session, at) => {
      if (session.taskId !== taskId) {
        throw new ArgumentInvalidException("this session is in another task", {
          metadata: { taskId, sessionId },
        });
      }
      return session.restore(at);
    });
  }

  public async write(
    queued: QueuedSession,
    change: SessionChange,
  ): Promise<SessionAggregate> {
    if (!this.held.has(queued)) {
      throw new Error("a session is written only inside its queue");
    }
    const session = await this.found(queued.sessionId);
    if (change(session, this.clock.now())) {
      await this.sessions.save(session);
    }
    return session;
  }

  public async taskToStart(sessionId: string): Promise<string | null> {
    const session = await this.sessions.getById(sessionId);
    return session === null ? null : this.on(session).taskId;
  }

  public async foundOn(sessionId: string): Promise<SessionAggregate> {
    return this.on(await this.found(sessionId));
  }

  public async found(sessionId: string): Promise<SessionAggregate> {
    const session = await this.sessions.getById(sessionId);
    if (session === null) {
      throw new ArgumentInvalidException("no session has this id", {
        metadata: { sessionId },
      });
    }
    return session;
  }

  private on(session: SessionAggregate): SessionAggregate {
    if (!session.isOn()) {
      throw new SessionOffException("the session is off", {
        metadata: { sessionId: session.id },
      });
    }
    return session;
  }
}
