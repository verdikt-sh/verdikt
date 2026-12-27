import type {
  ToolAskAnswer,
  ToolAskPort,
} from "@repo/core/modules/tool/adapters/tool-ask/tool-ask.port";

export class RefusingToolAskAdapter implements ToolAskPort {
  public ask(): Promise<ToolAskAnswer> {
    return Promise.resolve("no");
  }
}
