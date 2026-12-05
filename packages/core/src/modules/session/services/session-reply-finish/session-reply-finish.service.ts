import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
} from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type { SessionStop } from "@repo/core/modules/session/domain/services/session-ask/session-ask.domain-service";
import { SessionReplyFinishedEvent } from "@repo/core/modules/session/domain/session/session-reply-finished.event";
import {
  REPLY_FINISH_TIMINGS,
  type ReplyFinishTimings,
} from "@repo/core/modules/session/services/session-reply-finish/session-reply-finish.config";

interface Heard {
  n: number;
  startsWork: boolean;
}

interface Stopped {
  taskId: string;
  sessionId: string;
  n: number;
  stop: SessionStop;
}

@Injectable()
export class SessionReplyFinishService implements BeforeApplicationShutdown {
  private readonly lastHeard = new Map<string, number>();
  private readonly waiting = new Map<string, NodeJS.Timeout>();
  private readonly finished = new Set<string>();

  public constructor(
    @Inject(REPLY_FINISH_TIMINGS) private readonly timings: ReplyFinishTimings,
    private readonly events: EventBus,
  ) {}

  public heard(sessionId: string, { n, startsWork }: Heard): void {
    this.lastHeard.set(sessionId, n);
    this.cancel(sessionId);
    if (startsWork) {
      this.finished.delete(sessionId);
    }
  }

  public stopped({ taskId, sessionId, n, stop }: Stopped): void {
    if (
      this.lastHeard.get(sessionId) !== n ||
      stop.waitsOnWork ||
      this.finished.has(sessionId)
    ) {
      return;
    }
    this.cancel(sessionId);
    this.waiting.set(
      sessionId,
      setTimeout(() => {
        this.waiting.delete(sessionId);
        this.finished.add(sessionId);
        this.events.publish(
          new SessionReplyFinishedEvent(taskId, sessionId, stop.lastMessage),
        );
      }, this.timings.quietMs),
    );
  }

  public forget(sessionId: string): void {
    this.cancel(sessionId);
    this.lastHeard.delete(sessionId);
    this.finished.delete(sessionId);
  }

  public beforeApplicationShutdown(): void {
    for (const timer of this.waiting.values()) {
      clearTimeout(timer);
    }
    this.waiting.clear();
  }

  private cancel(sessionId: string): void {
    const timer = this.waiting.get(sessionId);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.waiting.delete(sessionId);
    }
  }
}
