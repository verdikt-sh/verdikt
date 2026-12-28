import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  showVerbatim,
} from "@repo/host/command/command-plan";
import { logText } from "@repo/host/command/script-log";
import { endOf, TaskScripts } from "@repo/host/command/task-scripts";

export class ScriptLogsRunner implements CommandRunner<"script logs"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"script logs">): Promise<CommandPlan> {
    const scripts = new TaskScripts(at);
    const named = await scripts.named(words.script, shared);
    if (shared.watch) {
      return { kind: "watch", pieces: await scripts.follow(named) };
    }
    const run = await scripts.read(named);
    return showVerbatim(run, logText(run, endOf(run.state)));
  }
}
