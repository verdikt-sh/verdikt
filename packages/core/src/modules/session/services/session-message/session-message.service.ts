import { Injectable } from "@nestjs/common";
import { SessionNotReadyException } from "@repo/core/modules/session/domain/session/session.exceptions";
import {
  SessionStatusService,
  type TypingInput,
} from "@repo/core/modules/session/services/session-status/session-status.service";

export interface SessionMessage {
  sessionId: string;
  text: string;
}

export type SessionTypist = (message: SessionMessage) => Promise<void>;

@Injectable()
export class SessionMessageService {
  private typist: SessionTypist | null = null;

  public constructor(private readonly status: SessionStatusService) {}

  public typeInto<T>(sessionId: string, input: TypingInput<T>): Promise<T> {
    return this.status.typeInto(sessionId, input);
  }

  public typeWith(typist: SessionTypist): void {
    this.typist = typist;
  }

  public async send(message: SessionMessage): Promise<void> {
    if (this.typist === null) {
      throw new SessionNotReadyException("no terminal types in sessions yet", {
        metadata: { sessionId: message.sessionId },
      });
    }
    await this.typist(message);
  }
}
