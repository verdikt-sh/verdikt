import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { RunNames } from "@repo/host/command/run-names";
import { StepReading, stepText } from "@repo/host/command/step-reading";

export class StepShowRunner implements CommandRunner<"step show"> {
  public async plan({
    words,
    options,
    shared,
    at,
  }: RunnerInput<"step show">): Promise<CommandPlan> {
    const step = await new RunNames(at).step(words.step, {
      shared,
      round: options.round,
    });
    const now = await new StepReading(at.host).read(step);
    return show(now, stepText(now, step.title));
  }
}
