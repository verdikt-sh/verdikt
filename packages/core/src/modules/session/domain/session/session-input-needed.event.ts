import type { SessionAsk } from "@repo/core/modules/session/domain/session/session.types";

export class SessionInputNeededEvent {
  public constructor(
    public readonly taskId: string,
    public readonly sessionId: string,
    public readonly ask: SessionAsk["ask"],
    public readonly request: string,
    public readonly toolQuestionId: string | null = null,
  ) {}
}
