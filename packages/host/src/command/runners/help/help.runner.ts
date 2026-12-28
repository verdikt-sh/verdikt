import { CommandHelp } from "@repo/host/command/command-help";
import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { COMMAND_TREE } from "@repo/host/command/command-tree";

export class HelpRunner implements CommandRunner<"help"> {
  private readonly help = new CommandHelp(COMMAND_TREE);

  public plan({ words }: RunnerInput<"help">): Promise<CommandPlan> {
    const { text, commands } = this.help.pageOf(words.words);
    return Promise.resolve(
      show({ commands: commands.map(({ card }) => card) }, text),
    );
  }
}
