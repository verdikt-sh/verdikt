import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { flowConversationStarted } from "@repo/host/command/flow-conversation";
import { FlowNames } from "@repo/host/command/flow-names";
import { sessionChoices } from "@repo/host/command/session-choices";
import { startingCall } from "@repo/host/command/session-starting";

export class FlowChangeRunner implements CommandRunner<"flow change"> {
  public async plan({
    words,
    options,
    line,
    at,
  }: RunnerInput<"flow change">): Promise<CommandPlan> {
    const flow = await new FlowNames(at).find(words.flow);
    const choices = await sessionChoices(at, options);
    const id = at.mint();
    const sessionId = at.mint();
    return {
      kind: "do",
      calls: [
        planned("task.changeFlow", {
          input: {
            id,
            flowId: flow.id,
            request: words.request,
            session: { id: sessionId, ...choices },
          },
          about: { title: flow.title, id },
        }),
        startingCall(sessionId),
      ],
      after: (answers) =>
        Promise.resolve(flowConversationStarted(answers, line)),
    };
  }
}
