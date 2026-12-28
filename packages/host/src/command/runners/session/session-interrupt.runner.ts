import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { noAgentIn, sessionToTypeIn } from "@repo/host/command/session-typed";

export class SessionInterruptRunner implements CommandRunner<"session interrupt"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"session interrupt">): Promise<CommandPlan> {
    const {
      session: { id, title },
    } = await sessionToTypeIn(at, words.session);
    return {
      kind: "do",
      calls: [
        planned("session.interrupt", {
          input: { sessionId: id },
          about: { title, id },
        }),
      ],
      failed: noAgentIn(id),
    };
  }
}
