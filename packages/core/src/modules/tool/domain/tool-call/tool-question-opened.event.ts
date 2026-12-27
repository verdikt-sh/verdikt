import type { ToolAsker } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";

export class ToolQuestionOpenedEvent {
  public constructor(
    public readonly props: {
      questionId: string;
      caller: ToolAsker;
      request: string;
    },
  ) {}
}
