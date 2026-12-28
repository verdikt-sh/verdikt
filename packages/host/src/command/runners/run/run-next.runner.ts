import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { shortIdOf } from "@repo/host/command/object-names";
import { RunFollowing } from "@repo/host/command/run-following";
import { RunNames } from "@repo/host/command/run-names";
import { runGone } from "@repo/host/command/run-reading";
import { waitFor } from "@repo/host/command/started-work";
import type { FlowRun } from "@repo/sdk";

const OVER: ReadonlySet<string> = new Set(["failed", "canceled", "suspended"]);

function goesOn({ status, done, stop, next, missing }: FlowRun): boolean {
  return (
    !OVER.has(status) &&
    !done &&
    stop === null &&
    next === null &&
    missing.length === 0
  );
}

export class RunNextRunner implements CommandRunner<"run next"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"run next">): Promise<CommandPlan> {
    const names = new RunNames(at);
    const session = await names.session(shared);
    const { id: runId } = await names.ofSession(session.id);
    const { host } = at;
    const run = await host.flow.run({ sessionId: session.id });
    if (run === null) {
      throw runGone();
    }
    if (!goesOn(run)) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_POSSIBLE_NOW",
        message: "The next step could not start from this session.",
        help: `verdikt run show ${shortIdOf(runId)}`,
      });
    }
    return {
      kind: "do",
      calls: [
        planned("flow.next", {
          input: { sessionId: session.id, fromStep: run.seq },
          about: { title: session.title, id: session.id },
        }),
      ],
      lookAgain: waitFor(runId),
      started: () => ({ runId }),
      after: (_, { waits }) =>
        waits
          ? new RunFollowing(at).settled(runId)
          : new RunFollowing(at).told(runId),
    };
  }
}
