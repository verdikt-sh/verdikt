import type { SessionExit } from "@repo/core/modules/session/domain/session/session.types";

export class SessionProgramFailedEvent {
  public constructor(
    public readonly props: {
      taskId: string;
      sessionId: string;
      exit: SessionExit;
      at: Date;
    },
  ) {}
}
