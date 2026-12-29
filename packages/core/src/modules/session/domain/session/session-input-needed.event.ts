import type { AgentAsk } from "@repo/core/modules/agent-provider/domain/agent/agent.types";

export class SessionInputNeededEvent {
  public constructor(
    public readonly taskId: string,
    public readonly sessionId: string,
    public readonly ask: AgentAsk["ask"],
    public readonly request: string,
    public readonly toolQuestionId: string | null = null,
    public readonly commandQuestionId: string | null = null,
  ) {}
}
