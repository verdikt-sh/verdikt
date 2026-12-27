import { Injectable } from "@nestjs/common";
import type { SessionPlace } from "@repo/core/modules/agent-account/domain/agent-account.types";
import { AccountChangesService } from "@repo/core/modules/agent-account/services/account-changes/account-changes.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

export interface SessionWork {
  isBusy: boolean;
  playsStep: boolean;
}

export interface SessionPrograms {
  worksOf(
    sessions: readonly SessionPlace[],
  ): Promise<ReadonlyMap<string, SessionWork>>;
  restart(session: SessionPlace): Promise<void>;
  turnOff(sessionId: string): Promise<void>;
}

export interface RunningSession extends SessionPlace {
  accountId: string;
}

function unknown(): Promise<never> {
  return Promise.reject(new Error("nothing runs the sessions"));
}

const NO_PROGRAMS: SessionPrograms = {
  worksOf: unknown,
  restart: unknown,
  turnOff: unknown,
};

const IDLE: SessionWork = { isBusy: false, playsStep: false };

@Injectable()
export class RunningSessionsService {
  private programs: SessionPrograms = NO_PROGRAMS;
  private readonly running = new Map<string, RunningSession>();
  private readonly settled = new Set<string>();

  public constructor(
    private readonly changes: AccountChangesService,
    private readonly logger: LoggingService,
  ) {}

  public programsWith(programs: SessionPrograms): void {
    this.programs = programs;
  }

  public all(): RunningSession[] {
    return [...this.running.values()];
  }

  public of(sessionId: string): RunningSession | null {
    return this.running.get(sessionId) ?? null;
  }

  public allSettled(): RunningSession[] {
    return this.all().filter(({ sessionId }) => this.settled.has(sessionId));
  }

  public settledOf(sessionId: string): RunningSession | null {
    return this.settled.has(sessionId) ? this.of(sessionId) : null;
  }

  public took(session: RunningSession): void {
    this.settled.delete(session.sessionId);
    this.hold(session);
  }

  public settles(session: RunningSession): void {
    this.settled.add(session.sessionId);
    this.hold(session);
  }

  public ended(sessionId: string): void {
    this.settled.delete(sessionId);
    if (this.running.delete(sessionId)) {
      this.changes.changed();
    }
  }

  public async workingOf<T extends SessionPlace>(
    sessions: readonly T[],
  ): Promise<(SessionWork & T)[]> {
    if (sessions.length === 0) {
      return [];
    }
    const works = await this.programs.worksOf(sessions);
    return sessions.map((session) => ({
      ...session,
      ...(works.get(session.sessionId) ?? IDLE),
    }));
  }

  public restart(sessions: readonly SessionPlace[]): void {
    for (const { sessionId, taskId } of sessions) {
      void this.programs
        .restart({ sessionId, taskId })
        .catch((error: unknown) => {
          this.logger.error(
            "a session could not be restarted on its new account",
            { sessionId, err: error },
          );
        });
    }
  }

  public async turnOffOn(accountId: string): Promise<void> {
    await Promise.all(
      this.allSettled()
        .filter((session) => session.accountId === accountId)
        .map(({ sessionId }) => this.programs.turnOff(sessionId)),
    );
  }

  private hold(session: RunningSession): void {
    const before = this.running.get(session.sessionId)?.accountId;
    this.running.set(session.sessionId, session);
    if (before !== session.accountId) {
      this.changes.changed();
    }
  }
}
