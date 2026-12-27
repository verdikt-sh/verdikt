import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import type {
  CommandLine,
  SharedGiven,
} from "@repo/host/command/command-words";
import { shortIdOf } from "@repo/host/command/object-names";
import { RunNames } from "@repo/host/command/run-names";
import { movedOr } from "@repo/host/command/run-outcome";
import { waitFor } from "@repo/host/command/started-work";
import { StepReading } from "@repo/host/command/step-reading";

interface SettleInput {
  readonly words: { readonly step: string };
  readonly shared: SharedGiven;
  readonly line: CommandLine;
  readonly at: RunnerPlace;
}

const FAILED = {
  "flow.approveStep": "The step could not be approved.",
  "flow.rejectStep": "The step could not be rejected.",
} as const;

export class StepSettleRunner
  implements CommandRunner<"step approve">, CommandRunner<"step reject">
{
  public constructor(private readonly path: keyof typeof FAILED) {}

  public async plan({
    words,
    shared,
    line,
    at,
  }: SettleInput): Promise<CommandPlan> {
    const step = await new RunNames(at).step(words.step, { shared });
    const { run } = await new StepReading(at.host).read(step);
    if (run.seq !== step.seq || run.suspension?.kind !== "approval") {
      throw new CommandRefusal({
        code: "COMMAND.NOT_POSSIBLE_NOW",
        message: "This step waits for no approval.",
        help: `verdikt step show ${step.title} --run ${shortIdOf(step.runId)}`,
      });
    }
    const calls = [
      planned(this.path, {
        input: { runId: step.runId, seq: step.seq },
        about: { title: step.title, detail: run.suspension.payload },
      }),
    ];
    const moved = movedOr(FAILED[this.path]);
    return {
      kind: "do",
      calls,
      lookAgain: waitFor(step.runId),
      started: () => ({ runId: step.runId }),
      after: (answers, { waits }) => moved({ answers, calls, line, at, waits }),
    };
  }
}
