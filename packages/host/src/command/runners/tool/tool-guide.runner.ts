import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";

export class ToolGuideRunner implements CommandRunner<"tool guide"> {
  public async plan({ at }: RunnerInput<"tool guide">): Promise<CommandPlan> {
    const guide = await at.host.tool.guide();
    return show(guide, guide.text);
  }
}
