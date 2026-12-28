import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { RunFollowing } from "@repo/host/command/run-following";
import { RunNames } from "@repo/host/command/run-names";
import { RunReading, runText } from "@repo/host/command/run-reading";
import { waitFor } from "@repo/host/command/started-work";

export class RunShowRunner implements CommandRunner<"run show"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"run show">): Promise<CommandPlan> {
    const { id } = await new RunNames(at).run(words.run, shared);
    if (shared.wait) {
      return {
        kind: "do",
        calls: [],
        lookAgain: waitFor(id),
        started: () => ({ runId: id }),
        after: () => new RunFollowing(at).settled(id),
      };
    }
    const now = await new RunReading(at.host).read(id);
    return show(now, runText(now));
  }
}
