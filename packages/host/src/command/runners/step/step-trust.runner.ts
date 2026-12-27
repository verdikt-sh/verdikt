import {
  type CommandPlan,
  type CommandRunner,
  type PlannedCall,
  planned,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { RunNames } from "@repo/host/command/run-names";
import {
  reviewScripts,
  scriptsAsked,
  scriptsDetail,
} from "@repo/host/command/script-review";
import {
  startingCall,
  toldWithoutStarts,
} from "@repo/host/command/session-starting";

export class StepTrustRunner implements CommandRunner<"step trust"> {
  public async plan({
    shared,
    line,
    at,
  }: RunnerInput<"step trust">): Promise<CommandPlan> {
    const session = await new RunNames(at).session(shared);
    const { questions } = await at.host.flow.prepareStep({
      sessionId: session.id,
    });
    if (questions.length === 0) {
      return show(
        { trusted: 0 },
        "The step of this session runs no script that waits to be trusted.",
      );
    }
    reviewScripts(at, scriptsAsked(questions));
    const calls: PlannedCall[] = [
      planned("flow.trustStep", {
        input: { sessionId: session.id, questions },
        about: {
          title: session.title,
          id: session.id,
          detail: scriptsDetail(questions),
        },
      }),
      startingCall(session.id),
    ];
    return {
      kind: "do",
      calls,
      after: (answers) =>
        Promise.resolve(toldWithoutStarts(line.entry, { calls, answers })),
    };
  }
}
