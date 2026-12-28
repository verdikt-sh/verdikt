import type { SkillCaller } from "@repo/core/modules/session/domain/session/session.types";
import type { SkillLevel } from "@repo/core/modules/skill/domain/skill/skill.types";

export class SessionSkillCalledEvent {
  public constructor(
    public readonly props: {
      taskId: string;
      sessionId: string;
      conversationId: string | null;
      skill: string;
      level: SkillLevel | null;
      caller: SkillCaller;
      stepIndex: number | null;
      model: string | null;
      effort: string | null;
      at: Date;
    },
  ) {}
}
