import type {
  ToolAskAnswer,
  ToolAskInput,
  ToolAskPort,
} from "@repo/core/modules/tool/adapters/tool-ask/tool-ask.port";

export class FakeToolAskAdapter implements ToolAskPort {
  public readonly asked: ToolAskInput[] = [];
  public readonly answers: ToolAskAnswer[] = [];

  public ask(input: ToolAskInput): Promise<ToolAskAnswer> {
    this.asked.push(input);
    return Promise.resolve(this.answers.shift() ?? "no");
  }
}
