import {
  type CommandPlan,
  type CommandRunner,
  type PlannedCall,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import {
  startingCall,
  toldWithoutStarts,
} from "@repo/host/command/session-starting";

export class SessionOnRunner implements CommandRunner<"session on"> {
  public async plan({
    words,
    line,
    at: { names },
  }: RunnerInput<"session on">): Promise<CommandPlan> {
    const named =
      words.session.length === 0
        ? [await names.own("session")]
        : await Promise.all(
            words.session.map((word) => names.find("session", word)),
          );
    const calls = named.flatMap(({ id, title }): PlannedCall[] => [
      planned("session.turn", {
        input: { sessionId: id, state: "on" },
        about: { title, id },
      }),
      startingCall(id),
    ]);
    return {
      kind: "do",
      calls,
      after: (answers) =>
        Promise.resolve(toldWithoutStarts(line.entry, { calls, answers })),
    };
  }
}
