import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { scriptText, TaskScripts } from "@repo/host/command/task-scripts";

export class ScriptShowRunner implements CommandRunner<"script show"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"script show">): Promise<CommandPlan> {
    const scripts = new TaskScripts(at);
    const named = await scripts.named(words.script, shared);
    const run = await scripts.read(named);
    return show(run, scriptText(run, named));
  }
}
