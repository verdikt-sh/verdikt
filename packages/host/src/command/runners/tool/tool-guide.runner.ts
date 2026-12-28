import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { COMMAND_NAME } from "@repo/host/command/command-voice";

const IN_A_SESSION = '"$VERDIKT_COMMAND"';

export class ToolGuideRunner implements CommandRunner<"tool guide"> {
  public async plan({ at }: RunnerInput<"tool guide">): Promise<CommandPlan> {
    const guide = await at.host.tool.guide();
    return show(
      guide,
      at.actor.kind === "person"
        ? guide.text.replaceAll(IN_A_SESSION, COMMAND_NAME)
        : guide.text,
    );
  }
}
