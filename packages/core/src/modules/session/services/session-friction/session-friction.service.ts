import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { FrictionVerdict } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { FrictionSentenceDomainService } from "@repo/core/modules/session/domain/services/friction-sentence/friction-sentence.domain-service";
import { FrictionReportedEvent } from "@repo/core/modules/session/domain/session/friction-reported.event";

export interface SessionFriction {
  taskId: string;
  sessionId: string;
  model: string | null;
  agent: string;
  agentVersion: string | null;
  text: string;
}

@Injectable()
export class SessionFrictionService {
  private readonly reportedAt = new Map<string, Date[]>();

  public constructor(
    private readonly sentences: FrictionSentenceDomainService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
  ) {}

  public report({ text, ...source }: SessionFriction): FrictionVerdict {
    const { sessionId } = source;
    const reportedAt = this.clock.now();
    const read = this.sentences.read({
      text,
      earlier: this.reportedAt.get(sessionId) ?? [],
      now: reportedAt,
    });
    if (read.sentence === null) {
      return { accepted: false, refusal: read.refusal, reason: read.reason };
    }
    this.reportedAt.set(sessionId, read.earlier);
    this.events.publish(
      new FrictionReportedEvent({
        ...source,
        sentence: read.sentence,
        reportedAt,
      }),
    );
    return { accepted: true, refusal: null };
  }

  public forget(sessionId: string): void {
    this.reportedAt.delete(sessionId);
  }
}
