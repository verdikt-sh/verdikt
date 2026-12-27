import type { ToolAsker } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";

export class ToolQuestionClosedEvent {
  public constructor(
    public readonly props: { questionId: string; caller: ToolAsker },
  ) {}
}
