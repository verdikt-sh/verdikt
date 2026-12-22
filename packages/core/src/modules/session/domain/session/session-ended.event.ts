import type { SessionExit } from "@repo/core/modules/session/domain/session/session.types";

export class SessionEndedEvent {
  public constructor(
    public readonly taskId: string,
    public readonly sessionId: string,
    public readonly exit: SessionExit | null,
  ) {}
}
