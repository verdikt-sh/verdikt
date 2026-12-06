import type { SkillCaller } from "@repo/core/modules/session/domain/session/session.types";

export class SessionSkillCalledEvent {
  public constructor(
    public readonly props: {
      taskId: string;
      sessionId: string;
      conversationId: string | null;
      skill: string;
      caller: SkillCaller;
      stepIndex: number | null;
      model: string | null;
      effort: string | null;
      at: Date;
    },
  ) {}
}
